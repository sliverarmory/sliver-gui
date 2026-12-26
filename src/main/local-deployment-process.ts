import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, mkdir, open, readdir, realpath, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { promisify } from "node:util";

import { readBoundedRegularFile } from "./secure-file.js";

const executeFile = promisify(execFile);
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const ENVIRONMENT_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;
const RECORD_VERSION = 1;
const MAX_RECORD_BYTES = 128 * 1024;
const LABEL_PREFIX = "com.slivergui.local-deployment.";
const UNIT_PREFIX = "sliver-gui-local-";

export interface LocalDeploymentProcessSpec {
  readonly id: string;
  readonly role: "server" | "builder" | "crackstation";
  readonly executable: string;
  readonly cwd: string;
  readonly args: readonly string[];
  readonly environment: Readonly<Record<string, string>>;
  readonly startAtLogin: boolean;
}

export interface LocalDeploymentProcessInspection {
  readonly running: boolean;
  readonly pid?: number;
  readonly error?: string;
}

export interface LocalDeploymentCommandResult {
  readonly stdout: string;
  readonly stderr: string;
}

export interface LocalDeploymentProcessManagerOptions {
  readonly rootDirectory: string;
  /** Test seams; production uses the current OS, user home, UID, and native command runner. */
  readonly platform?: NodeJS.Platform;
  readonly homeDirectory?: string;
  readonly uid?: number;
  readonly runCommand?: (file: string, args: readonly string[]) => Promise<LocalDeploymentCommandResult>;
}

interface ProcessRecord {
  readonly version: typeof RECORD_VERSION;
  readonly spec: LocalDeploymentProcessSpec;
  readonly definitionHash: string;
}

/**
 * Owns only services created from its private records and exact native definitions.
 * The caller persists deployment metadata separately; these records are the authority
 * for native service ownership after the GUI restarts.
 */
export class LocalDeploymentProcessManager {
  private readonly rootDirectory: string;
  private readonly platform: NodeJS.Platform;
  private readonly homeDirectory: string;
  private readonly uid: number | undefined;
  private readonly runCommand: (file: string, args: readonly string[]) => Promise<LocalDeploymentCommandResult>;
  private readonly pending = new Map<string, Promise<unknown>>();

  constructor(options: LocalDeploymentProcessManagerOptions) {
    if (!isAbsolute(options.rootDirectory)) throw new Error("Local deployment root must be absolute");
    this.rootDirectory = options.rootDirectory;
    this.platform = options.platform ?? process.platform;
    this.homeDirectory = options.homeDirectory ?? homedir();
    this.uid = options.uid ?? process.getuid?.();
    this.runCommand = options.runCommand ?? runNativeCommand;
  }

  async start(spec: LocalDeploymentProcessSpec): Promise<void> {
    assertSupported(this.platform);
    const normalized = normalizeSpec(spec);
    await this.serialize(normalized.id, async () => {
      const definition = this.definition(normalized);
      const expectedHash = sha256(definition);
      await assertRuntimeInputs(normalized);
      const previous = await this.readRecord(normalized.id);
      if (previous && (specFingerprint(previous.spec) !== specFingerprint(normalized) || previous.definitionHash !== expectedHash)) {
        throw new Error("This local deployment ID already belongs to a different process");
      }

      const path = this.nativePath(normalized);
      const existing = await readOptionalRegularFile(path, MAX_RECORD_BYTES);
      if (existing !== undefined && existing !== definition) {
        throw new Error("The local deployment service definition changed outside the GUI");
      }
      if (existing === undefined) {
        if (this.platform === "darwin") {
          const loaded = await this.launchdPrint(this.launchTarget(normalized.id));
          if (loaded !== undefined) throw new Error("The local deployment service label is already loaded");
        } else {
          const status = await this.systemdStatus(unitName(normalized.id));
          if (status.active) throw new Error("The local deployment unit name is already active");
        }
      }
      if (!previous) {
        await this.createRecord({ version: RECORD_VERSION, spec: normalized, definitionHash: expectedHash });
      }
      if (existing === undefined) await writeExclusiveFile(path, definition);

      try {
        if (this.platform === "darwin") {
          const target = this.launchTarget(normalized.id);
          const loaded = await this.launchdPrint(target);
          if (loaded === undefined) {
            await this.runCommand("launchctl", ["bootstrap", this.launchDomain(), path]);
          } else if (!await launchdOwnsPath(loaded, path)) {
            throw new Error("The local deployment service label is owned by another job");
          } else if (!launchdPid(loaded)) {
            await this.runCommand("launchctl", ["kickstart", target]);
          }
        } else {
          const previousUnit = await this.systemdStatus(unitName(normalized.id));
          if (previousUnit.active && previousUnit.fragmentPath && previousUnit.fragmentPath !== path) {
            throw new Error("The local deployment unit name is owned by another job");
          }
          await this.runCommand("systemctl", ["--user", "daemon-reload"]);
          const unit = unitName(normalized.id);
          await this.runCommand("systemctl", ["--user", normalized.startAtLogin ? "enable" : "start", ...(normalized.startAtLogin ? ["--now"] : []), unit]);
        }
      } catch (error) {
        if (existing === undefined) await this.rollbackUnstartedDefinition(normalized, path).catch(() => undefined);
        throw error;
      }
    });
  }

  async stop(id: string): Promise<void> {
    assertSupported(this.platform);
    validateId(id);
    await this.serialize(id, async () => {
      const record = await this.readRecord(id);
      if (!record) return;
      await this.stopOwned(record);
    });
  }

  async inspect(id: string): Promise<LocalDeploymentProcessInspection> {
    if (this.platform !== "darwin" && this.platform !== "linux") {
      return { running: false, error: "Local deployment is unsupported on this platform" };
    }
    validateId(id);
    return this.serialize(id, async () => {
      const record = await this.readRecord(id);
      if (!record) return { running: false };
      const path = this.nativePath(record.spec);
      let definition: string | undefined;
      try {
        definition = await readOptionalRegularFile(path, MAX_RECORD_BYTES);
      } catch {
        return { running: false, error: "Unable to verify the local service definition" };
      }
      if (definition !== undefined && sha256(definition) !== record.definitionHash) {
        return { running: false, error: "The local service definition changed outside the GUI" };
      }
      try {
        if (this.platform === "darwin") {
          const output = await this.launchdPrint(this.launchTarget(id));
          if (output === undefined) return { running: false };
          if (definition === undefined) return { running: false, error: "The loaded local service definition is missing" };
          if (!await launchdOwnsPath(output, path)) return { running: false, error: "The local service label is owned by another job" };
          const pid = launchdPid(output);
          return pid === undefined ? { running: false } : { running: true, pid };
        }
        const status = await this.systemdStatus(unitName(id));
        if (status.active && definition === undefined) return { running: false, error: "The loaded local service definition is missing" };
        if (status.active && status.fragmentPath !== path) return { running: false, error: "The local unit name is owned by another job" };
        return status.active && status.pid > 0 ? { running: true, pid: status.pid } : { running: false };
      } catch {
        return { running: false, error: "Unable to inspect the local deployment process" };
      }
    });
  }

  async remove(id: string): Promise<void> {
    assertSupported(this.platform);
    validateId(id);
    await this.serialize(id, async () => {
      const record = await this.readRecord(id);
      if (!record) return;
      await this.stopOwned(record);
      await unlink(this.recordPath(id));
    });
  }

  /** Stop GUI-scoped jobs on a normal application exit; login jobs remain running. */
  async stopAppScoped(): Promise<void> {
    if (this.platform !== "darwin" && this.platform !== "linux") return;
    const directory = this.recordsDirectory();
    let entries: string[];
    try {
      entries = await readdir(directory);
    } catch (error) {
      if (isNotFound(error)) return;
      throw error;
    }
    const failures: unknown[] = [];
    for (const entry of entries) {
      const match = /^([0-9a-f-]+)\.json$/u.exec(entry);
      if (!match?.[1] || !UUID_V4.test(match[1])) continue;
      const id = match[1];
      try {
        await this.serialize(id, async () => {
          const record = await this.readRecord(id);
          if (record && !record.spec.startAtLogin) await this.stopOwned(record);
        });
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) throw new AggregateError(failures, "Some GUI-scoped local deployments could not be stopped");
  }

  private async stopOwned(record: ProcessRecord): Promise<void> {
    const { spec } = record;
    const path = this.nativePath(spec);
    const definition = await readOptionalRegularFile(path, MAX_RECORD_BYTES);
    if (definition !== undefined && sha256(definition) !== record.definitionHash) {
      throw new Error("The local deployment service definition changed outside the GUI");
    }

    if (this.platform === "darwin") {
      const target = this.launchTarget(spec.id);
      const loaded = await this.launchdPrint(target);
      if (loaded !== undefined) {
        if (definition === undefined) throw new Error("The loaded local service definition is missing");
        if (!await launchdOwnsPath(loaded, path)) throw new Error("The local service label is owned by another job");
        await this.runCommand("launchctl", ["bootout", target]);
      }
    } else {
      const unit = unitName(spec.id);
      const state = await this.systemdStatus(unit);
      if (state.active && definition === undefined) {
        throw new Error("The loaded local service definition is missing");
      }
      if (state.active && state.fragmentPath !== path) throw new Error("The local unit name is owned by another job");
      if (definition !== undefined) {
        await this.runCommand("systemctl", ["--user", spec.startAtLogin ? "disable" : "stop", ...(spec.startAtLogin ? ["--now"] : []), unit]);
      }
    }

    if (definition !== undefined) await unlink(path);
    if (this.platform === "linux" && definition !== undefined) {
      await this.runCommand("systemctl", ["--user", "daemon-reload"]);
    }
  }

  private async rollbackUnstartedDefinition(spec: LocalDeploymentProcessSpec, path: string): Promise<void> {
    if (this.platform === "darwin") {
      const loaded = await this.launchdPrint(this.launchTarget(spec.id));
      if (loaded !== undefined) return;
      await unlink(path);
      return;
    }
    await this.runCommand("systemctl", ["--user", "disable", "--now", unitName(spec.id)]);
    await unlink(path);
    await this.runCommand("systemctl", ["--user", "daemon-reload"]);
  }

  private async systemdStatus(unit: string): Promise<{ active: boolean; pid: number; fragmentPath: string | undefined }> {
    try {
      const result = await this.runCommand("systemctl", ["--user", "show", unit, "--property=LoadState,ActiveState,MainPID,FragmentPath", "--no-pager"]);
      const pid = Number(/^MainPID=(\d+)$/mu.exec(result.stdout)?.[1] ?? "0");
      return {
        active: /^ActiveState=active$/mu.test(result.stdout),
        pid: Number.isSafeInteger(pid) ? pid : 0,
        fragmentPath: /^FragmentPath=(.*)$/mu.exec(result.stdout)?.[1],
      };
    } catch (error) {
      const stdout = (error as { stdout?: unknown } | null)?.stdout;
      if (typeof stdout === "string" && /^LoadState=not-found$/mu.test(stdout)) {
        return { active: false, pid: 0, fragmentPath: undefined };
      }
      throw error;
    }
  }

  private async launchdPrint(target: string): Promise<string | undefined> {
    try {
      return (await this.runCommand("launchctl", ["print", target])).stdout;
    } catch (error) {
      if (isLaunchdNotLoaded(error)) return undefined;
      throw error;
    }
  }

  private definition(spec: LocalDeploymentProcessSpec): string {
    return this.platform === "darwin" ? launchAgentPlist(spec) : systemdUnit(spec);
  }

  private nativePath(spec: LocalDeploymentProcessSpec): string {
    if (this.platform === "darwin") {
      const directory = spec.startAtLogin
        ? join(this.homeDirectory, "Library", "LaunchAgents")
        : join(this.rootDirectory, "local-deployment-processes", "agents");
      return join(directory, `${LABEL_PREFIX}${spec.id}.plist`);
    }
    return join(this.homeDirectory, ".config", "systemd", "user", unitName(spec.id));
  }

  private recordsDirectory(): string {
    return join(this.rootDirectory, "local-deployment-processes", "records");
  }

  private recordPath(id: string): string {
    return join(this.recordsDirectory(), `${id}.json`);
  }

  private async readRecord(id: string): Promise<ProcessRecord | undefined> {
    const raw = await readOptionalRegularFile(this.recordPath(id), MAX_RECORD_BYTES);
    if (raw === undefined) return undefined;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("Local deployment ownership record is invalid");
    }
    if (!isRecord(parsed)) throw new Error("Local deployment ownership record is invalid");
    const spec = normalizeSpec(parsed.spec);
    if (spec.id !== id || parsed.definitionHash !== sha256(this.definition(spec))) {
      throw new Error("Local deployment ownership record does not match its service");
    }
    return { version: RECORD_VERSION, spec, definitionHash: parsed.definitionHash };
  }

  private async createRecord(record: ProcessRecord): Promise<void> {
    const path = this.recordPath(record.spec.id);
    await writeExclusiveFile(path, JSON.stringify(record));
  }

  private launchDomain(): string {
    if (this.uid === undefined || !Number.isSafeInteger(this.uid) || this.uid < 0) {
      throw new Error("Cannot determine the current macOS GUI user");
    }
    return `gui/${this.uid}`;
  }

  private launchTarget(id: string): string {
    return `${this.launchDomain()}/${LABEL_PREFIX}${id}`;
  }

  private async serialize<T>(id: string, action: () => Promise<T>): Promise<T> {
    const previous = this.pending.get(id) ?? Promise.resolve();
    const result = previous.catch(() => undefined).then(action);
    this.pending.set(id, result);
    try {
      return await result;
    } finally {
      if (this.pending.get(id) === result) this.pending.delete(id);
    }
  }
}

function normalizeSpec(spec: LocalDeploymentProcessSpec): LocalDeploymentProcessSpec {
  validateId(spec.id);
  if (spec.role !== "server" && spec.role !== "builder" && spec.role !== "crackstation") {
    throw new Error("Invalid local deployment role");
  }
  validatePath(spec.executable, "executable");
  validatePath(spec.cwd, "working directory");
  if (typeof spec.startAtLogin !== "boolean") throw new Error("Invalid local deployment startup mode");
  if (!Array.isArray(spec.args) || spec.args.length > 64) throw new Error("Invalid local deployment arguments");
  const args = spec.args.map((argument) => {
    validateText(argument, "argument");
    return argument;
  });
  if (!spec.environment || typeof spec.environment !== "object" || Array.isArray(spec.environment)) {
    throw new Error("Invalid local deployment environment");
  }
  const entries = Object.entries(spec.environment);
  if (entries.length > 64) throw new Error("Invalid local deployment environment");
  const environment: Record<string, string> = {};
  for (const [name, value] of entries.sort(([left], [right]) => left.localeCompare(right))) {
    if (!ENVIRONMENT_NAME.test(name)) throw new Error("Invalid local deployment environment name");
    validateText(value, "environment value");
    environment[name] = value;
  }
  return { id: spec.id, role: spec.role, executable: spec.executable, cwd: spec.cwd, args, environment, startAtLogin: spec.startAtLogin };
}

function validateId(id: string): void {
  if (typeof id !== "string" || !UUID_V4.test(id)) throw new Error("Invalid local deployment ID");
}

function validatePath(path: string, label: string): void {
  validateText(path, label);
  if (!isAbsolute(path)) throw new Error(`Local deployment ${label} must be absolute`);
}

function validateText(value: string, label: string): void {
  if (typeof value !== "string" || value.length > 8192 || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw new Error(`Invalid local deployment ${label}`);
  }
}

function specFingerprint(spec: LocalDeploymentProcessSpec): string {
  return sha256(JSON.stringify(normalizeSpec(spec)));
}

function isRecord(value: unknown): value is ProcessRecord {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ProcessRecord>;
  return candidate.version === RECORD_VERSION && typeof candidate.definitionHash === "string" &&
    /^[a-f0-9]{64}$/u.test(candidate.definitionHash) && !!candidate.spec && typeof candidate.spec === "object";
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function unitName(id: string): string {
  return `${UNIT_PREFIX}${id}.service`;
}

function launchAgentPlist(spec: LocalDeploymentProcessSpec): string {
  const argumentsXml = [spec.executable, ...spec.args].map((argument) => `      <string>${xmlEscape(argument)}</string>`).join("\n");
  const environmentXml = Object.entries(spec.environment)
    .map(([name, value]) => `      <key>${xmlEscape(name)}</key>\n      <string>${xmlEscape(value)}</string>`).join("\n");
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    `  <string>${LABEL_PREFIX}${spec.id}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    argumentsXml,
    '  </array>',
    '  <key>WorkingDirectory</key>',
    `  <string>${xmlEscape(spec.cwd)}</string>`,
    '  <key>EnvironmentVariables</key>',
    '  <dict>',
    environmentXml,
    '  </dict>',
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>KeepAlive</key>',
    '  <true/>',
    '</dict>',
    '</plist>',
    '',
  ].join("\n");
}

function xmlEscape(value: string): string {
  return value.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;").replace(/'/gu, "&apos;");
}

function systemdUnit(spec: LocalDeploymentProcessSpec): string {
  const environment = Object.entries(spec.environment)
    .map(([name, value]) => `Environment="${systemdEscape(`${name}=${value}`)}"`);
  return [
    '[Unit]',
    `Description=Sliver GUI local ${spec.role} deployment ${spec.id}`,
    '',
    '[Service]',
    'Type=exec',
    `WorkingDirectory=${systemdEscape(spec.cwd)}`,
    ...environment,
    `ExecStart=${[spec.executable, ...spec.args].map((argument) => `"${systemdEscape(argument, true)}"`).join(" ")}`,
    'Restart=on-failure',
    'RestartSec=5s',
    'TimeoutStopSec=15s',
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join("\n");
}

function systemdEscape(value: string, command = false): string {
  const escaped = value.replace(/\\/gu, "\\\\").replace(/"/gu, '\\"').replace(/%/gu, "%%");
  return command ? escaped.replace(/\$/gu, "$$$$") : escaped;
}

function launchdPid(output: string): number | undefined {
  const match = /^\s*pid = (\d+)\s*$/mu.exec(output);
  if (!match) return undefined;
  const pid = Number(match[1]);
  return Number.isSafeInteger(pid) && pid > 0 ? pid : undefined;
}

async function launchdOwnsPath(output: string, path: string): Promise<boolean> {
  return /^\s*path = (.*)$/mu.exec(output)?.[1] === await realpath(path);
}

async function assertRuntimeInputs(spec: LocalDeploymentProcessSpec): Promise<void> {
  const executable = await lstat(spec.executable);
  if (!executable.isFile() || executable.isSymbolicLink() || (executable.mode & 0o111) === 0) {
    throw new Error("Local deployment executable is not a regular executable file");
  }
  const cwd = await lstat(spec.cwd);
  if (!cwd.isDirectory() || cwd.isSymbolicLink()) throw new Error("Local deployment working directory is not a regular directory");
}

async function readOptionalRegularFile(path: string, maxBytes: number): Promise<string | undefined> {
  try {
    const { data } = await readBoundedRegularFile(path, {
      label: "Local deployment ownership file",
      maxBytes,
      requirePrivateMode: true,
    });
    try {
      return data.toString("utf8");
    } finally {
      data.fill(0);
    }
  } catch (error) {
    if (isNotFound(error)) return undefined;
    throw error;
  }
}

async function writeExclusiveFile(path: string, data: string): Promise<void> {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const parent = await lstat(directory);
  if (!parent.isDirectory() || parent.isSymbolicLink()) throw new Error("Local deployment directory is not a regular directory");
  const temporaryPath = join(directory, `.${randomUUID()}.tmp`);
  try {
    const handle = await open(temporaryPath, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | (process.platform === "win32" ? 0 : constants.O_NOFOLLOW), 0o600);
    try {
      await handle.writeFile(data, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await link(temporaryPath, path);
  } finally {
    await unlink(temporaryPath).catch(() => undefined);
  }
}

async function runNativeCommand(file: string, args: readonly string[]): Promise<LocalDeploymentCommandResult> {
  const result = await executeFile(file, [...args], { encoding: "utf8", timeout: 10_000, maxBuffer: 1024 * 1024, windowsHide: true, shell: false });
  return { stdout: result.stdout, stderr: result.stderr };
}

function assertSupported(platform: NodeJS.Platform): void {
  if (platform !== "darwin" && platform !== "linux") throw new Error("Local deployment is unsupported on this platform");
}

function isNotFound(error: unknown): boolean {
  return !!error && typeof error === "object" && "code" in error && error.code === "ENOENT";
}

function isLaunchdNotLoaded(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; stderr?: unknown; message?: unknown };
  return candidate.code === 113 ||
    (typeof candidate.stderr === "string" && /Could not find service|service not found/iu.test(candidate.stderr)) ||
    (typeof candidate.message === "string" && /Could not find service|service not found/iu.test(candidate.message));
}
