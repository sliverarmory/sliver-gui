import { execFile } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, unlink } from "node:fs/promises";
import { createConnection } from "node:net";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

import { SliverClient, parseConfig } from "sliver-script";

import type { ManagedServerReference, OperationResult } from "../shared/contracts.js";
import {
  LOCAL_DEPLOYMENT_STATE_VERSION,
  parseCreateLocalDeploymentInput,
  parseLocalDeploymentIdInput,
  parseLocalDeploymentPreflightInput,
  parseLocalServerConfigInput,
  parseLocalDeploymentLogsInput,
  type CreateLocalDeploymentInput,
  type LocalDeploymentHostOs,
  type LocalDeploymentIdInput,
  type LocalDeploymentInstallPhase,
  type LocalDeploymentInstallProgress,
  type LocalDeploymentInstallProgressSnapshot,
  type LocalDeploymentKind,
  type LocalDeploymentPreflight,
  type LocalDeploymentPreflightInput,
  type LocalDeploymentRecord,
  type LocalDeploymentSnapshot,
  type LocalDeploymentTarget,
  type LocalServerConfigInput,
  type LocalDeploymentLogsInput,
  type LocalDeploymentLogsSnapshot,
} from "../shared/local-deployment-contracts.js";
import type { SliverReleaseCatalog } from "./sliver-release-download.js";
import { CrackstationReleaseDownloader, SliverReleaseDownloader } from "./sliver-release-download.js";
import { LocalDeploymentStore, type StoredLocalDeploymentRecord } from "./local-deployment-store.js";
import { assertPrivateMode, readBoundedRegularFile, writePrivateFileExclusiveAtomic, writePrivateFileAtomic } from "./secure-file.js";
import { TEXT_EDITOR_MAX_BYTES } from "../shared/text-editor-contracts.js";
import { LocalCrackstationIdentityStore, crackstationServerIdentity } from "./local-crackstation-identity.js";
import { resolveLocalCrackstationHostUUID } from "./local-crackstation-host.js";
import { lookupLocalCrackstationOwner } from "./crackstation-owner-lookup.js";
import { createLocalWorkerRegistrationMonitor } from "./local-worker-registration.js";

const execFileAsync = promisify(execFile);
const PROFILE_LIMIT = 4 * 1024 * 1024;
const TARGET_TOKEN_LIFETIME_MS = 5 * 60 * 1000;
const MAX_TARGET_BINDINGS = 64;
const BUILDER_REGISTRATION_TIMEOUT_MS = 45_000;
const CRACKSTATION_REGISTRATION_TIMEOUT_MS = 180_000;
const INSTALL_OUTPUT_CHUNK_LIMIT = 16 * 1024;
const INSTALL_OUTPUT_LIMIT = 256 * 1024;
const INSTALL_OUTPUT_CHUNKS_LIMIT = 512;
const INSTALL_SESSION_LIMIT = 8;
const INSTALL_PROGRESS_EMIT_INTERVAL_MS = 100;
const LOG_TAIL_BYTES = 128 * 1024;

interface MutableInstallProgress {
  requestId: string;
  deploymentId: string | null;
  kind: LocalDeploymentKind;
  phase: LocalDeploymentInstallPhase;
  percent: number;
  status: LocalDeploymentInstallProgress["status"];
  truncated: boolean;
  chunks: { sequence: number; bytes: Uint8Array }[];
  byteLength: number;
  nextSequence: number;
  downloadMilestone: number;
  lastEmittedAt: number;
  emitTimer: ReturnType<typeof setTimeout> | null;
}

export interface LocalDeploymentProcessSpec {
  readonly id: string;
  readonly role: LocalDeploymentKind;
  readonly executable: string;
  readonly cwd: string;
  readonly args: readonly string[];
  readonly environment: Readonly<Record<string, string>>;
  readonly startAtLogin: boolean;
}

/** Structural boundary implemented by the platform-specific process adapter. */
export interface LocalDeploymentProcesses {
  start(spec: LocalDeploymentProcessSpec): Promise<void>;
  stop(id: string): Promise<void>;
  inspect(id: string): Promise<{ readonly running: boolean; readonly pid?: number; readonly error?: string }>;
  remove(id: string): Promise<void>;
  stopAppScoped(): Promise<void>;
}

export interface LocalDeploymentActiveConfig {
  readonly configName: string;
  readonly configBytes: Buffer;
}

export interface RemoteWorkerProfileTarget {
  readonly targetDigest: string;
  readonly targetName: string;
  readonly targetEndpoint: string;
  readonly targetPort: number;
  readonly managedCloudServer: ManagedServerReference | null;
}

export interface RemoteWorkerProfileInput extends RemoteWorkerProfileTarget {
  readonly operatorName: string;
  readonly permission: "builder" | "crackstation";
  readonly crackstationHostUUID?: string;
}

/** The provider creates a restricted operator on the current remote server over SSH. */
export interface RemoteWorkerProfileProvider {
  availability(target: RemoteWorkerProfileTarget): Promise<boolean>;
  create(input: RemoteWorkerProfileInput): Promise<Buffer>;
  resolveCrackstationOwner?(target: RemoteWorkerProfileTarget, hostUUID: string): Promise<string | null>;
}

export interface LocalDeploymentServiceOptions {
  readonly rootDirectory: string;
  readonly operatorConfigDirectory: string;
  readonly processManager: LocalDeploymentProcesses;
  readonly releaseDownloader: Pick<SliverReleaseDownloader, "latestRelease" | "stagePrivate">;
  readonly crackstationReleaseDownloader: Pick<CrackstationReleaseDownloader, "latestRelease" | "stagePrivate">;
  readonly copyActiveConfig: (contentsId: number) => Promise<LocalDeploymentActiveConfig>;
  readonly resolveCloudManagedServer?: (configDigest: string) => ManagedServerReference | null;
  readonly remoteProfileProvider?: RemoteWorkerProfileProvider;
  readonly store?: LocalDeploymentStore;
  readonly runLocalOperator?: (input: LocalOperatorInput) => Promise<Buffer>;
  readonly probeServer?: (profile: Buffer) => Promise<void>;
  readonly probeWorker?: (profile: Buffer, kind: "builder" | "crackstation", name: string,
    isRunning?: () => Promise<boolean>, registrationFailure?: () => Promise<string | null>) => Promise<void>;
  readonly getCrackstationHostUUID?: () => Promise<string>;
  readonly resolveLocalCrackstationOwner?: (root: string, hostUUID: string) => Promise<string | null>;
  readonly idFactory?: () => string;
  readonly now?: () => number;
  readonly platform?: NodeJS.Platform;
  readonly arch?: string;
}

export interface LocalOperatorInput {
  readonly executable: string;
  readonly serverRoot: string;
  readonly outputPath: string;
  readonly operatorName: string;
  readonly endpointHost: string;
  readonly port: number;
  readonly permission: "all" | "builder" | "crackstation";
}

interface TargetBinding {
  readonly token: string;
  readonly contentsId: number;
  readonly digest: string;
  readonly endpoint: string;
  readonly port: number;
  readonly name: string;
  readonly source: "local" | "cloud" | "remote";
  readonly serverId: string | null;
  readonly managedCloudServer: ManagedServerReference | null;
  readonly expiresAt: number;
}

interface InspectedTarget {
  readonly summary: LocalDeploymentTarget;
  readonly configBytes: Buffer;
  readonly digest: string;
  readonly endpoint: string;
  readonly port: number;
  readonly serverId: string | null;
  readonly managedCloudServer: ManagedServerReference | null;
}

export class LocalDeploymentService {
  readonly #options: LocalDeploymentServiceOptions;
  readonly #store: LocalDeploymentStore;
  readonly #listeners = new Set<() => void>();
  readonly #installProgressListeners = new Set<() => void>();
  readonly #installProgress = new Map<string, MutableInstallProgress>();
  readonly #targets = new Map<string, TargetBinding>();
  #targetSourceContentsId: number | null = null;
  #shuttingDown = false;
  #mutationChain: Promise<void> = Promise.resolve();

  private constructor(options: LocalDeploymentServiceOptions, store: LocalDeploymentStore) {
    this.#options = options;
    this.#store = store;
  }

  static async create(options: LocalDeploymentServiceOptions): Promise<LocalDeploymentService> {
    const store = options.store ?? await LocalDeploymentStore.load(options.rootDirectory);
    const service = new LocalDeploymentService(options, store);
    await service.#reconcileAfterRestart();
    return service;
  }

  setTargetSource(contentsId: number | null): void {
    if (contentsId !== null && (!Number.isSafeInteger(contentsId) || contentsId < 1)) {
      throw new TypeError("Invalid local deployment target source");
    }
    this.#targetSourceContentsId = contentsId;
    this.#targets.clear();
    this.#emitChanged();
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  subscribeInstallProgress(listener: () => void): () => void {
    this.#installProgressListeners.add(listener);
    return () => this.#installProgressListeners.delete(listener);
  }

  getInstallProgress(): LocalDeploymentInstallProgressSnapshot {
    return { sessions: [...this.#installProgress.values()].map((session) => ({
      requestId: session.requestId, deploymentId: session.deploymentId, kind: session.kind,
      phase: session.phase, percent: session.percent, status: session.status,
      truncated: session.truncated,
      chunks: session.chunks.map(({ sequence, bytes }) => ({ sequence, bytes: Uint8Array.from(bytes) })),
    })) };
  }

  /** Revalidates the initiating workspace before binding main-only SSH setup. */
  async getRemoteTargetForSshSetup(): Promise<RemoteWorkerProfileTarget | null> {
    const target = await this.#inspectTarget();
    try {
      return target.serverId ? null : remoteTarget(target);
    } finally { target.configBytes.fill(0); }
  }

  reconcileProcessStates(): Promise<void> {
    return this.#mutate(() => this.#reconcileAfterRestart());
  }

  /** Prevents new mutations and waits for an already running deployment operation. */
  beginShutdown(): Promise<void> {
    this.#shuttingDown = true;
    this.#targets.clear();
    return this.#mutationChain;
  }

  async getSnapshot(): Promise<OperationResult<LocalDeploymentSnapshot>> {
    try {
      const currentTarget = await this.#currentTargetSummary();
      return { ok: true, value: this.#snapshot(currentTarget) };
    } catch {
      return { ok: false, error: "Local deployments could not be read" };
    }
  }

  async getLogs(value: LocalDeploymentLogsInput): Promise<OperationResult<LocalDeploymentLogsSnapshot>> {
    let input: LocalDeploymentLogsInput;
    try { input = parseLocalDeploymentLogsInput(value); }
    catch { return { ok: false, error: "Invalid local deployment log request" }; }
    const record = this.#store.getState().records.find(({ id }) => id === input.id);
    if (!record?.binarySha256) {
      return { ok: false, error: "Managed local deployment logs are unavailable" };
    }
    const paths = deploymentPaths(this.#store.rootDirectory, record);
    const runtimeRoot = record.kind === "server" ? paths.serverRoot : paths.workerRoot;
    const logPath = record.kind === "crackstation"
      ? join(runtimeRoot, "crackstation.log")
      : join(runtimeRoot, "logs", "sliver.log");
    try {
      await assertPrivateDirectory(paths.base);
      await assertPrivateDirectory(runtimeRoot);
      if (record.kind !== "crackstation") await assertPrivateDirectory(join(runtimeRoot, "logs"));
      return { ok: true, value: await readPrivateLogTail(logPath) };
    } catch (error) {
      if (isNotFound(error)) return { ok: true, value: { text: "", truncated: false } };
      return { ok: false, error: "Managed local deployment logs could not be read" };
    }
  }

  /** Resolves only a selected, installed local server's private Sliver config for main-owned editing. */
  async resolveServerConfigPath(value: LocalServerConfigInput): Promise<OperationResult<string>> {
    let input: LocalServerConfigInput;
    try { input = parseLocalServerConfigInput(value); }
    catch { return { ok: false, error: "Invalid local server config request" }; }
    const record = this.#store.getState().records.find(({ id }) => id === input.id);
    if (!record || record.kind !== "server" || !record.binarySha256) {
      return { ok: false, error: "Managed local server config is unavailable" };
    }
    const paths = deploymentPaths(this.#store.rootDirectory, record);
    const configPath = join(paths.serverRoot, "configs", "server.yaml");
    try {
      for (const directory of [this.#store.rootDirectory, join(this.#store.rootDirectory, "deployments"),
        paths.base, paths.serverRoot, join(paths.serverRoot, "configs")]) {
        await assertPrivateDirectory(directory);
      }
      const file = await readBoundedRegularFile(configPath, {
        label: "Managed local server config", maxBytes: TEXT_EDITOR_MAX_BYTES, requirePrivateMode: true,
      });
      file.data.fill(0);
      return { ok: true, value: configPath };
    } catch (error) {
      return { ok: false, error: isNotFound(error)
        ? "Server config has not been generated yet"
        : "Managed local server config could not be opened" };
    }
  }

  async preflight(value: LocalDeploymentPreflightInput): Promise<OperationResult<LocalDeploymentPreflight>> {
    let input: LocalDeploymentPreflightInput;
    try { input = parseLocalDeploymentPreflightInput(value); }
    catch { return { ok: false, error: "Invalid local deployment preflight request" }; }
    const hostOs = hostPlatform(this.#options.platform ?? process.platform);
    const hostArch = this.#options.arch ?? process.arch;
    let activeServer: LocalDeploymentTarget = { status: "none", reason: "Connect to a Sliver server first" };
    if (hostOs === "win32") return { ok: true, value: {
      kind: input.kind, hostOs, hostArch, eligible: false,
      reason: "Local deployment is not supported on Windows yet", activeServer,
    } };
    let target: InspectedTarget | undefined;
    try {
      if (input.kind !== "server") {
        target = await this.#inspectTarget();
        activeServer = target.summary;
      }
      const asset = releaseTarget(input.kind, hostOs, hostArch);
      if (!asset) return { ok: true, value: {
        kind: input.kind, hostOs, hostArch, eligible: false,
        reason: `No verified ${input.kind} release is supported for ${hostOs}/${hostArch}`,
        activeServer,
      } };
      const downloader = input.kind === "crackstation"
        ? this.#options.crackstationReleaseDownloader : this.#options.releaseDownloader;
      const catalog = await downloader.latestRelease();
      if (!catalogHasAsset(catalog, asset)) return { ok: true, value: {
        kind: input.kind, hostOs, hostArch, eligible: false,
        reason: `The current ${input.kind} release does not include ${hostOs}/${hostArch}`,
        activeServer,
      } };
      if (input.kind === "server") return { ok: true, value: {
        kind: input.kind, hostOs, hostArch, eligible: true, reason: null, activeServer,
      } };
      if (!target || target.summary.status !== "connected") return { ok: true, value: {
        kind: input.kind, hostOs, hostArch, eligible: false,
        reason: activeServer.status === "connected" ? "Connect to a Sliver server first" : activeServer.reason,
        activeServer,
      } };
      if (target.serverId === null) {
        const remote = this.#options.remoteProfileProvider;
        const available = remote && await remote.availability(remoteTarget(target));
        if (!available) return { ok: true, value: {
          kind: input.kind, hostOs, hostArch, eligible: false,
          reason: "SSH access is required to create a restricted worker profile on the current server",
          setupRequired: "ssh", activeServer,
        } };
      }
      const now = (this.#options.now ?? Date.now)();
      for (const [pendingToken, binding] of this.#targets) {
        if (binding.expiresAt <= now) this.#targets.delete(pendingToken);
      }
      if (this.#targets.size >= MAX_TARGET_BINDINGS) {
        throw new Error("Too many local deployment targets are awaiting confirmation; wait for them to expire");
      }
      const token = randomBytes(32).toString("base64url");
      this.#targets.set(token, {
        token, contentsId: this.#targetSourceContentsId!, digest: target.digest,
        endpoint: target.endpoint, port: target.port, name: target.summary.name, source: target.summary.source,
        serverId: target.serverId, managedCloudServer: target.managedCloudServer,
        expiresAt: now + TARGET_TOKEN_LIFETIME_MS,
      });
      return { ok: true, value: { kind: input.kind, hostOs, hostArch, eligible: true,
        reason: null, activeServer, targetToken: token } };
    } catch (error) {
      return { ok: true, value: { kind: input.kind, hostOs, hostArch, eligible: false,
        reason: displayError(error, "Local deployment preflight failed"), activeServer } };
    } finally {
      target?.configBytes.fill(0);
    }
  }

  create(value: CreateLocalDeploymentInput): Promise<OperationResult<LocalDeploymentRecord>> {
    let input: CreateLocalDeploymentInput;
    try { input = parseCreateLocalDeploymentInput(value); }
    catch { return Promise.resolve({ ok: false, error: "Invalid local deployment request" }); }
    const progressError = this.#beginInstallProgress(input);
    if (progressError) return Promise.resolve({ ok: false, error: progressError });
    return this.#mutate(async () => {
      if (this.#shuttingDown) return { ok: false as const, error: "Local deployment manager is shutting down" };
      if (input.expectedRevision !== this.#store.getState().revision) {
        return { ok: false as const, error: "Local deployments changed; refresh and try again" };
      }
      return input.kind === "server" ? this.#createServer(input) : this.#createWorker(input);
    }).then((result) => {
      this.#finishInstallProgress(input.requestId, result.ok);
      return result;
    }, (error: unknown) => {
      this.#finishInstallProgress(input.requestId, false);
      throw error;
    });
  }

  start(value: LocalDeploymentIdInput): Promise<OperationResult<LocalDeploymentRecord>> {
    return this.#mutate(async () => {
      if (this.#shuttingDown) return { ok: false, error: "Local deployment manager is shutting down" };
      const record = this.#recordForAction(value);
      if (!record.ok) return record;
      let current = record.value;
      try {
        await this.#verifyInstallation(record.value);
        const paths = deploymentPaths(this.#store.rootDirectory, record.value);
        const monitor = record.value.kind === "server" ? null : await createLocalWorkerRegistrationMonitor({
          kind: record.value.kind, deploymentDirectory: paths.base, workerRootDirectory: paths.workerRoot,
        });
        await this.#options.processManager.start(this.#processSpec(record.value));
        const loaded = await readBoundedRegularFile(paths.profile, {
          label: "Local deployment profile", maxBytes: PROFILE_LIMIT, requirePrivateMode: true,
        });
        try {
          if (record.value.kind === "server") {
            await (this.#options.probeServer ?? probeServer)(loaded.data);
          } else {
            try {
              await (this.#options.probeWorker ?? probeWorker)(loaded.data, record.value.kind,
                workerProcessName(record.value), async () => (await this.#options.processManager.inspect(record.value.id)).running,
                monitor?.checkFailure);
            } catch (error) {
              if (record.value.kind !== "crackstation" || !isCrackstationOwnerMismatch(error)) throw error;
              const target = await this.#inspectTarget();
              try {
                if (target.summary.status !== "connected" || crackstationServerIdentity(parseConfig(loaded.data).ca_certificate) !==
                  crackstationServerIdentity(parseConfig(target.configBytes).ca_certificate)) throw error;
                const binding: TargetBinding = { token: "", contentsId: this.#targetSourceContentsId!,
                  digest: target.digest, endpoint: target.endpoint, port: target.port, name: target.summary.name,
                  source: target.summary.source, serverId: target.serverId, managedCloudServer: target.managedCloudServer,
                  expiresAt: 0 };
                current = await this.#recoverCrackstationProfile(current, binding, target.configBytes, error);
                const recoveredMonitor = await createLocalWorkerRegistrationMonitor({ kind: "crackstation",
                  deploymentDirectory: paths.base, workerRootDirectory: paths.workerRoot });
                await this.#options.processManager.start(this.#processSpec(current));
                await (this.#options.probeWorker ?? probeWorker)(target.configBytes, "crackstation", workerProcessName(current),
                  async () => (await this.#options.processManager.inspect(current.id)).running, recoveredMonitor.checkFailure);
              } finally { target.configBytes.fill(0); }
            }
          }
        } finally { loaded.data.fill(0); }
        const next = await this.#replace({ ...current, status: "running", lastError: null });
        return { ok: true, value: publicRecord(next) };
      } catch (error) {
        await this.#options.processManager.stop(record.value.id).catch(() => undefined);
        await this.#replace({ ...current, status: "stopped",
          lastError: displayError(error, "Local deployment could not be started") }).catch(() => undefined);
        return { ok: false, error: displayError(error, "Local deployment could not be started") };
      }
    });
  }

  stop(value: LocalDeploymentIdInput): Promise<OperationResult<LocalDeploymentRecord>> {
    return this.#mutate(async () => {
      if (this.#shuttingDown) return { ok: false, error: "Local deployment manager is shutting down" };
      const record = this.#recordForAction(value);
      if (!record.ok) return record;
      try {
        await this.#options.processManager.stop(record.value.id);
        const next = await this.#replace({ ...record.value, status: "stopped", lastError: null });
        return { ok: true, value: publicRecord(next) };
      } catch (error) { return { ok: false, error: displayError(error, "Local deployment could not be stopped") }; }
    });
  }

  remove(value: LocalDeploymentIdInput): Promise<OperationResult<LocalDeploymentSnapshot>> {
    return this.#mutate(async () => {
      if (this.#shuttingDown) return { ok: false, error: "Local deployment manager is shutting down" };
      const record = this.#recordForAction(value);
      if (!record.ok) return record;
      if (record.value.kind === "server" && this.#store.getState().records.some(({ serverId }) => serverId === record.value.id)) {
        return { ok: false, error: "Remove local workers before removing their server" };
      }
      try {
        await this.#retainCrackstationIdentity(record.value);
        await this.#options.processManager.remove(record.value.id);
        await this.#removeOwnedFiles(record.value);
        await this.#store.remove(record.value.id, this.#store.getState().revision);
        this.#emitChanged();
        return { ok: true, value: this.#snapshot(await this.#currentTargetSummary()) };
      } catch (error) { return { ok: false, error: displayError(error, "Local deployment could not be removed") }; }
    });
  }

  async #createServer(input: Extract<CreateLocalDeploymentInput, { kind: "server" }>): Promise<OperationResult<LocalDeploymentRecord>> {
    const id = (this.#options.idFactory ?? randomUUID)();
    const createdAt = new Date((this.#options.now ?? Date.now)()).toISOString();
    let record: StoredLocalDeploymentRecord = {
      id, kind: "server", name: input.name, mode: input.mode, status: "installing", version: null,
      targetName: null, multiplayerPort: input.multiplayerPort, createdAt, updatedAt: createdAt,
      lastError: null, binarySha256: null, profileSha256: null, targetDigest: null,
      targetEndpoint: null, targetSource: null, serverId: null,
      savedConfigFileName: `local-server-${id}.cfg`,
    };
    try {
      const asset = requireReleaseTarget("server", this.#options);
      await this.#store.create(record, input.expectedRevision);
      this.#attachInstallDeployment(input.requestId, id);
      this.#emitChanged();
      const paths = deploymentPaths(this.#store.rootDirectory, record);
      await mkdir(paths.serverRoot, { recursive: true, mode: 0o700 });
      this.#setInstallStage(input.requestId, "downloading", 10, "Downloading the verified Sliver server release.");
      const staged = await this.#options.releaseDownloader.stagePrivate(asset, paths.binary,
        (received, total) => this.#updateInstallDownload(input.requestId, received, total));
      this.#setInstallStage(input.requestId, "verifying", 70, "Verifying the server binary.");
      const binarySha256 = await fileDigest(paths.binary, "Local server binary", 1024 * 1024 * 1024);
      record = await this.#replace({ ...record, version: staged.version, binarySha256 });
      const operatorName = operatorNameFor(id, "server");
      this.#setInstallStage(input.requestId, "profile", 80, "Generating a local operator profile.");
      const profile = await (this.#options.runLocalOperator ?? runLocalOperator)({
        executable: paths.binary, serverRoot: paths.serverRoot, outputPath: paths.profile,
        operatorName, endpointHost: "127.0.0.1", port: input.multiplayerPort, permission: "all",
      });
      try {
        assertProfile(profile, operatorName, "127.0.0.1", input.multiplayerPort);
        const profileSha256 = digest(profile);
        const savedPath = join(this.#options.operatorConfigDirectory, record.savedConfigFileName!);
        await writePrivateFileExclusiveAtomic(savedPath, profile);
        record = await this.#replace({ ...record, profileSha256 });
        this.#setInstallStage(input.requestId, "starting", 88, "Starting the Sliver server.");
        await this.#options.processManager.start(this.#processSpec(record));
        this.#setInstallStage(input.requestId, "connecting", 95, "Checking the server RPC connection.");
        await (this.#options.probeServer ?? probeServer)(profile);
        record = await this.#replace({ ...record, status: "running", lastError: null });
        return { ok: true, value: publicRecord(record) };
      } finally { profile.fill(0); }
    } catch (error) {
      await this.#options.processManager.stop(id).catch(() => undefined);
      if (!record.profileSha256) {
        await removeUnverifiedProfile(deploymentPaths(this.#store.rootDirectory, record).profile).catch(() => undefined);
      }
      await this.#markFailed(id, error);
      return { ok: false, error: displayError(error, "Local server deployment failed") };
    }
  }

  async #createWorker(input: Extract<CreateLocalDeploymentInput, { kind: "builder" | "crackstation" }>): Promise<OperationResult<LocalDeploymentRecord>> {
    const binding = this.#targets.get(input.targetToken);
    this.#targets.delete(input.targetToken);
    if (!binding || binding.expiresAt <= (this.#options.now ?? Date.now)() ||
      binding.contentsId !== this.#targetSourceContentsId) {
      return { ok: false, error: "The current server selection expired; run preflight again" };
    }
    let target: InspectedTarget;
    try { target = await this.#inspectTarget(); }
    catch (error) { return { ok: false, error: displayError(error, "The current server is unavailable") }; }
    const id = (this.#options.idFactory ?? randomUUID)();
    try {
      if (target.digest !== binding.digest || target.endpoint !== binding.endpoint || target.port !== binding.port ||
        target.serverId !== binding.serverId) {
        return { ok: false, error: "The current Sliver connection changed; run preflight again" };
      }
      const createdAt = new Date((this.#options.now ?? Date.now)()).toISOString();
      let record: StoredLocalDeploymentRecord = {
        id, kind: input.kind, name: input.name, mode: input.mode, status: "installing", version: null,
        targetName: binding.name, multiplayerPort: null, createdAt, updatedAt: createdAt,
        lastError: null, binarySha256: null, profileSha256: null, targetDigest: binding.digest,
        targetEndpoint: binding.endpoint, targetSource: binding.source, serverId: binding.serverId,
        savedConfigFileName: null,
      };
      try {
        const asset = requireReleaseTarget(record.kind, this.#options);
        if (record.kind === "crackstation") await this.#assertNoDuplicateCrackstation(target.configBytes);
        await this.#store.create(record, input.expectedRevision);
        this.#attachInstallDeployment(input.requestId, id);
        this.#emitChanged();
        const paths = deploymentPaths(this.#store.rootDirectory, record);
        const downloader = record.kind === "crackstation"
          ? this.#options.crackstationReleaseDownloader : this.#options.releaseDownloader;
        this.#setInstallStage(input.requestId, "downloading", 10,
          `Downloading the verified ${record.kind} release.`);
        const staged = await downloader.stagePrivate(asset, paths.binary,
          (received, total) => this.#updateInstallDownload(input.requestId, received, total));
        this.#setInstallStage(input.requestId, "verifying", 70, "Verifying the worker binary.");
        const binarySha256 = await fileDigest(paths.binary, "Local worker binary", 1024 * 1024 * 1024);
        record = await this.#replace({ ...record, version: staged.version, binarySha256 });
        const hostUUID = record.kind === "crackstation"
          ? await (this.#options.getCrackstationHostUUID ?? resolveLocalCrackstationHostUUID)() : undefined;
        const identities = hostUUID ? new LocalCrackstationIdentityStore(this.#store.rootDirectory,
          parseConfig(target.configBytes).ca_certificate, hostUUID) : null;
        const retained = await identities?.read();
        let operatorName = retained?.operatorName ?? identities?.defaultOperatorName() ?? operatorNameFor(id, record.kind);
        this.#setInstallStage(input.requestId, "profile", 80,
          `Provisioning a restricted ${record.kind} profile on the current server.`);
        let profile = retained?.profile ?? null;
        if (profile) {
          // The CA binds the credential to its server, independently of endpoint or GUI login changes.
          const config = parseConfig(profile);
          profile.fill(0);
          profile = Buffer.from(JSON.stringify({ ...config, lhost: binding.endpoint, lport: binding.port }));
        } else {
          await identities?.save(operatorName, null);
          profile = await this.#generateWorkerProfile(record, binding, paths.profile, operatorName);
        }
        try {
          assertProfile(profile, operatorName, binding.endpoint, binding.port);
          if (crackstationServerIdentity(parseConfig(profile).ca_certificate) !==
            crackstationServerIdentity(parseConfig(target.configBytes).ca_certificate)) {
            throw new Error("The generated worker profile belongs to a different Sliver server");
          }
          await identities?.save(operatorName, profile);
          await writePrivateFileAtomic(paths.profile, profile);
          record = await this.#replace({ ...record, profileSha256: digest(profile) });
        } finally { profile.fill(0); }
        this.#setInstallStage(input.requestId, "starting", 88, `Starting the local ${record.kind}.`);
        let monitor = await createLocalWorkerRegistrationMonitor({ kind: input.kind,
          deploymentDirectory: paths.base, workerRootDirectory: paths.workerRoot });
        await this.#options.processManager.start(this.#processSpec(record));
        this.#setInstallStage(input.requestId, "connecting", 95,
          `Checking ${record.kind} registration with the current server.`);
        const probe = () => (this.#options.probeWorker ?? probeWorker)(target.configBytes, input.kind,
          workerProcessName(record), async () => (await this.#options.processManager.inspect(record.id)).running,
          monitor.checkFailure);
        try {
          await probe();
        } catch (error) {
          if (!identities || !hostUUID || !isCrackstationOwnerMismatch(error)) throw error;
          this.#setInstallStage(input.requestId, "connecting", 95,
            "Recovering the existing crackstation identity from the current server.");
          record = await this.#recoverCrackstationProfile(record, binding, target.configBytes, error);
          monitor = await createLocalWorkerRegistrationMonitor({ kind: input.kind,
            deploymentDirectory: paths.base, workerRootDirectory: paths.workerRoot });
          await this.#options.processManager.start(this.#processSpec(record));
          await probe();
        }
        record = await this.#replace({ ...record, status: "running", lastError: null });
        return { ok: true, value: publicRecord(record) };
      } catch (error) {
        await this.#options.processManager.stop(id).catch(() => undefined);
        if (!record.profileSha256) {
          await removeUnverifiedProfile(deploymentPaths(this.#store.rootDirectory, record).profile).catch(() => undefined);
        }
        await this.#markFailed(id, error);
        return { ok: false, error: displayError(error, "Local worker deployment failed") };
      }
    } finally { target.configBytes.fill(0); }
  }

  async #generateWorkerProfile(record: StoredLocalDeploymentRecord, binding: TargetBinding, outputPath: string,
    operatorName: string, crackstationHostUUID?: string): Promise<Buffer> {
    if (binding.serverId) {
      const server = this.#store.getState().records.find(({ id }) => id === binding.serverId);
      if (!server || server.kind !== "server" || server.status !== "running" || !server.multiplayerPort) {
        throw new Error("The local managed server is not running");
      }
      await this.#verifyInstallation(server);
      const serverPaths = deploymentPaths(this.#store.rootDirectory, server);
      return (this.#options.runLocalOperator ?? runLocalOperator)({
        executable: serverPaths.binary, serverRoot: serverPaths.serverRoot, outputPath,
        operatorName, endpointHost: "127.0.0.1", port: server.multiplayerPort,
        permission: record.kind === "builder" ? "builder" : "crackstation",
      });
    }
    const provider = this.#options.remoteProfileProvider;
    if (!provider || !await provider.availability(remoteTargetFromBinding(binding))) {
      throw new Error("SSH access is required to create a restricted worker profile on the current server");
    }
    return provider.create({ ...remoteTargetFromBinding(binding), operatorName,
      permission: record.kind === "builder" ? "builder" : "crackstation",
      ...(crackstationHostUUID ? { crackstationHostUUID } : {}) });
  }

  async #resolveCrackstationOwner(binding: TargetBinding, hostUUID: string): Promise<string | null> {
    if (binding.serverId) {
      const server = this.#store.getState().records.find(({ id }) => id === binding.serverId);
      if (!server || server.kind !== "server" || server.status !== "running") throw new Error("The local managed server is not running");
      return (this.#options.resolveLocalCrackstationOwner ?? lookupLocalCrackstationOwner)(
        deploymentPaths(this.#store.rootDirectory, server).serverRoot, hostUUID);
    }
    const provider = this.#options.remoteProfileProvider;
    if (!provider?.resolveCrackstationOwner || !await provider.availability(remoteTargetFromBinding(binding))) {
      throw new Error("Crackstation registration failed: crackstation host is owned by another client identity; SSH access is required to recover it");
    }
    return provider.resolveCrackstationOwner(remoteTargetFromBinding(binding), hostUUID);
  }

  async #recoverCrackstationProfile(record: StoredLocalDeploymentRecord, binding: TargetBinding,
    observerProfile: Buffer, registrationError: Error): Promise<StoredLocalDeploymentRecord> {
    try {
      await this.#options.processManager.stop(record.id);
      const hostUUID = await (this.#options.getCrackstationHostUUID ?? resolveLocalCrackstationHostUUID)();
      const owner = await this.#resolveCrackstationOwner(binding, hostUUID);
      if (!owner) throw registrationError;
      const paths = deploymentPaths(this.#store.rootDirectory, record);
      // The operator CLI refuses an existing output file. Keep the current
      // verified profile intact until the fresh export has passed validation.
      const recoveryPath = join(paths.base, `.profile-recovery-${randomUUID()}.cfg`);
      let recovered: Buffer | undefined;
      try {
        recovered = await this.#generateWorkerProfile(record, binding, recoveryPath, owner, hostUUID);
        assertProfile(recovered, owner, binding.endpoint, binding.port);
        const ca = parseConfig(observerProfile).ca_certificate;
        if (crackstationServerIdentity(parseConfig(recovered).ca_certificate) !== crackstationServerIdentity(ca)) {
          throw new Error("The recovered worker profile belongs to a different Sliver server");
        }
        await new LocalCrackstationIdentityStore(this.#store.rootDirectory, ca, hostUUID).save(owner, recovered);
        await writePrivateFileAtomic(paths.profile, recovered);
        return await this.#replace({ ...record, profileSha256: digest(recovered) });
      } finally {
        recovered?.fill(0);
        await removeUnverifiedProfile(recoveryPath);
      }
    } catch (error) {
      if (error === registrationError) throw error;
      throw new Error(`${registrationError.message}. Identity recovery failed: ${displayError(error, "Unable to recover the existing server identity")}`);
    }
  }

  async #retainCrackstationIdentity(record: StoredLocalDeploymentRecord): Promise<void> {
    if (record.kind !== "crackstation" || !record.profileSha256) return;
    const loaded = await readBoundedRegularFile(deploymentPaths(this.#store.rootDirectory, record).profile, {
      label: "Local crackstation profile", maxBytes: PROFILE_LIMIT, requirePrivateMode: true,
    });
    try {
      if (digest(loaded.data) !== record.profileSha256) throw new Error("Local deployment files changed after installation");
      const config = parseConfig(loaded.data);
      const hostUUID = await (this.#options.getCrackstationHostUUID ?? resolveLocalCrackstationHostUUID)();
      const identities = new LocalCrackstationIdentityStore(this.#store.rootDirectory, config.ca_certificate, hostUUID);
      const retained = await identities.read();
      try {
        if (!retained || retained.operatorName === config.operator) await identities.save(config.operator, loaded.data);
      } finally { retained?.profile?.fill(0); }
    } finally { loaded.data.fill(0); }
  }

  async #assertNoDuplicateCrackstation(target: Buffer): Promise<void> {
    const server = crackstationServerIdentity(parseConfig(target).ca_certificate);
    for (const candidate of this.#store.getState().records) {
      if (candidate.kind !== "crackstation" || !candidate.profileSha256) continue;
      const loaded = await readBoundedRegularFile(deploymentPaths(this.#store.rootDirectory, candidate).profile, {
        label: "Local crackstation profile", maxBytes: PROFILE_LIMIT, requirePrivateMode: true,
      });
      try {
        if (crackstationServerIdentity(parseConfig(loaded.data).ca_certificate) === server) {
          throw new Error("A crackstation deployment already exists for this host and server; start or remove it before creating another");
        }
      } finally { loaded.data.fill(0); }
    }
  }

  #processSpec(record: StoredLocalDeploymentRecord): LocalDeploymentProcessSpec {
    const paths = deploymentPaths(this.#store.rootDirectory, record);
    const args = record.kind === "server"
      ? ["daemon", "--lhost", "0.0.0.0", "--lport", String(record.multiplayerPort)]
      : record.kind === "builder"
        ? ["builder", "--config", paths.profile, "--name", workerProcessName(record)]
        : ["connect", "--config", paths.profile, "--disable-tui", "--name", workerProcessName(record)];
    const environment = record.kind === "crackstation"
      ? { SLIVER_CRACKSTATION_ROOT_DIR: paths.workerRoot }
      : { SLIVER_ROOT_DIR: record.kind === "server" ? paths.serverRoot : paths.workerRoot,
          SLIVER_CLIENT_ROOT_DIR: paths.clientRoot };
    return { id: record.id, role: record.kind, executable: paths.binary, cwd: paths.base,
      args, environment, startAtLogin: record.mode === "login" };
  }

  async #verifyInstallation(record: StoredLocalDeploymentRecord): Promise<void> {
    if (!record.binarySha256 || !record.profileSha256) throw new Error("Local deployment installation is incomplete");
    const paths = deploymentPaths(this.#store.rootDirectory, record);
    if (await fileDigest(paths.binary, "Local deployment binary", 1024 * 1024 * 1024) !== record.binarySha256 ||
      await fileDigest(paths.profile, "Local deployment profile", PROFILE_LIMIT) !== record.profileSha256) {
      throw new Error("Local deployment files changed after installation");
    }
  }

  async #removeOwnedFiles(record: StoredLocalDeploymentRecord): Promise<void> {
    const paths = deploymentPaths(this.#store.rootDirectory, record);
    await removeOwnedFile(paths.binary, record.binarySha256, "Local deployment binary", 1024 * 1024 * 1024);
    await removeOwnedFile(paths.profile, record.profileSha256, "Local deployment profile", PROFILE_LIMIT);
    if (!record.profileSha256) await removeUnverifiedProfile(paths.profile);
    if (record.savedConfigFileName) {
      await removeOwnedFile(join(this.#options.operatorConfigDirectory, record.savedConfigFileName),
        record.profileSha256, "Saved local operator profile", PROFILE_LIMIT);
    }
    // Preserve serverRoot and workerRoot: they can contain Sliver keys, database,
    // hashes, and audit records. A separate reviewed cleanup can remove them.
  }

  #recordForAction(value: LocalDeploymentIdInput): OperationResult<StoredLocalDeploymentRecord> {
    let input: LocalDeploymentIdInput;
    try { input = parseLocalDeploymentIdInput(value); }
    catch { return { ok: false, error: "Invalid local deployment identity" }; }
    if (input.expectedRevision !== this.#store.getState().revision) {
      return { ok: false, error: "Local deployments changed; refresh and try again" };
    }
    const record = this.#store.getState().records.find(({ id }) => id === input.id);
    return record ? { ok: true, value: record } : { ok: false, error: "Local deployment no longer exists" };
  }

  async #replace(record: StoredLocalDeploymentRecord): Promise<StoredLocalDeploymentRecord> {
    const next = { ...record, updatedAt: new Date((this.#options.now ?? Date.now)()).toISOString() };
    const state = await this.#store.replace(next, this.#store.getState().revision);
    this.#emitChanged();
    return state.records.find(({ id }) => id === record.id)!;
  }

  async #markFailed(id: string, error: unknown): Promise<void> {
    const record = this.#store.getState().records.find((candidate) => candidate.id === id);
    if (!record) return;
    await this.#replace({ ...record, status: "failed", lastError: displayError(error, "Installation failed") }).catch(() => undefined);
  }

  async #reconcileAfterRestart(): Promise<void> {
    for (const record of this.#store.getState().records) {
      if (record.status === "failed") continue;
      if (record.status === "installing") {
        await this.#replace({ ...record, status: "failed", lastError: "Installation was interrupted" });
        continue;
      }
      try {
        const inspection = await this.#options.processManager.inspect(record.id);
        const status = inspection.running ? "running" : "stopped";
        if (record.status !== status) {
          await this.#replace({ ...record, status, lastError: inspection.error ?? null });
        }
      } catch (error) {
        await this.#replace({ ...record, status: "failed",
          lastError: displayError(error, "Local service inspection failed") });
      }
    }
  }

  async #inspectTarget(): Promise<InspectedTarget> {
    const contentsId = this.#targetSourceContentsId;
    if (contentsId === null) throw new Error("Connect to a Sliver server in a workspace first");
    const active = await this.#options.copyActiveConfig(contentsId);
    const configBytes = active.configBytes;
    try {
      const config = parseConfig(configBytes);
      if (config.wg !== undefined) throw new Error("WireGuard operator profiles are unavailable for local workers");
      const digestValue = digest(configBytes);
      const local = this.#store.getState().records.find((record) => record.kind === "server" &&
        record.profileSha256 === digestValue);
      const managedCloudServer = this.#options.resolveCloudManagedServer?.(digestValue) ?? null;
      const source = local ? "local" : managedCloudServer ? "cloud" : "remote";
      const name = local?.name ?? managedCloudServer?.name ?? active.configName;
      const endpoint = config.lhost;
      if (!endpoint || endpoint === "0.0.0.0" || endpoint === "::") throw new Error("The current operator profile has no reachable server address");
      return { summary: { status: "connected", name, endpoint, source }, configBytes,
        digest: digestValue, endpoint, port: config.lport, serverId: local?.id ?? null, managedCloudServer };
    } catch (error) {
      configBytes.fill(0);
      throw error;
    }
  }

  async #currentTargetSummary(): Promise<LocalDeploymentTarget> {
    if (this.#targetSourceContentsId === null) return { status: "none", reason: "Connect to a Sliver server in a workspace first" };
    try {
      const target = await this.#inspectTarget();
      target.configBytes.fill(0);
      return target.summary;
    } catch (error) {
      return { status: "none", reason: displayError(error, "No active Sliver server") };
    }
  }

  #snapshot(currentTarget: LocalDeploymentTarget): LocalDeploymentSnapshot {
    const state = this.#store.getState();
    return { v: LOCAL_DEPLOYMENT_STATE_VERSION, revision: state.revision,
      records: state.records.map(publicRecord), currentTarget };
  }

  #emitChanged(): void {
    for (const listener of this.#listeners) {
      try { listener(); } catch { /* Advisory notification. */ }
    }
  }

  #beginInstallProgress(input: CreateLocalDeploymentInput): string | null {
    if (this.#installProgress.has(input.requestId)) return "This deployment request was already used";
    if (this.#installProgress.size >= INSTALL_SESSION_LIMIT) {
      const finished = [...this.#installProgress].find(([, session]) => session.status !== "running");
      if (!finished) return "Too many local deployments are in progress";
      if (finished[1].emitTimer) clearTimeout(finished[1].emitTimer);
      this.#installProgress.delete(finished[0]);
    }
    const session: MutableInstallProgress = {
      requestId: input.requestId, deploymentId: null, kind: input.kind,
      phase: "preparing", percent: 5, status: "running", truncated: false,
      chunks: [], byteLength: 0, nextSequence: 1, downloadMilestone: 0,
      lastEmittedAt: 0, emitTimer: null,
    };
    this.#installProgress.set(input.requestId, session);
    this.#appendInstallOutput(session, `Preparing local ${input.kind} deployment.\n`);
    this.#emitInstallProgress(session);
    return null;
  }

  #attachInstallDeployment(requestId: string, deploymentId: string): void {
    const session = this.#installProgress.get(requestId);
    if (!session) return;
    session.deploymentId = deploymentId;
    this.#emitInstallProgress(session);
  }

  #setInstallStage(requestId: string, phase: LocalDeploymentInstallPhase, percent: number, line: string): void {
    const session = this.#installProgress.get(requestId);
    if (!session || session.status !== "running") return;
    session.phase = phase;
    session.percent = Math.max(session.percent, percent);
    this.#appendInstallOutput(session, `${line}\n`);
    this.#emitInstallProgress(session);
  }

  #updateInstallDownload(requestId: string, received: number, total: number): void {
    const session = this.#installProgress.get(requestId);
    if (!session || session.phase !== "downloading" || !Number.isFinite(received) ||
      !Number.isFinite(total) || total <= 0) return;
    const fraction = Math.max(0, Math.min(1, received / total));
    const milestone = Math.floor(fraction * 4) * 25;
    if (milestone > session.downloadMilestone) {
      session.downloadMilestone = milestone;
      this.#appendInstallOutput(session, `Download ${milestone}% complete.\n`);
    }
    const percent = 10 + Math.floor(fraction * 50);
    if (percent <= session.percent) return;
    session.percent = percent;
    if (received >= total) this.#emitInstallProgress(session);
    else this.#queueInstallProgressEmit(session);
  }

  #finishInstallProgress(requestId: string, success: boolean): void {
    const session = this.#installProgress.get(requestId);
    if (!session) return;
    session.status = success ? "complete" : "failed";
    session.phase = success ? "complete" : "failed";
    if (success) session.percent = 100;
    this.#appendInstallOutput(session, success ? "Local deployment is ready.\n" : "Local deployment failed.\n");
    this.#emitInstallProgress(session);
  }

  #appendInstallOutput(session: MutableInstallProgress, text: string): void {
    const bytes = Buffer.from(text, "utf8");
    if (bytes.byteLength > INSTALL_OUTPUT_CHUNK_LIMIT ||
      session.byteLength + bytes.byteLength > INSTALL_OUTPUT_LIMIT ||
      session.chunks.length >= INSTALL_OUTPUT_CHUNKS_LIMIT) {
      session.truncated = true;
      return;
    }
    session.chunks.push({ sequence: session.nextSequence++, bytes });
    session.byteLength += bytes.byteLength;
  }

  #queueInstallProgressEmit(session: MutableInstallProgress): void {
    const elapsed = Date.now() - session.lastEmittedAt;
    if (elapsed >= INSTALL_PROGRESS_EMIT_INTERVAL_MS) {
      this.#emitInstallProgress(session);
      return;
    }
    if (session.emitTimer) return;
    session.emitTimer = setTimeout(() => {
      session.emitTimer = null;
      this.#emitInstallProgress(session);
    }, INSTALL_PROGRESS_EMIT_INTERVAL_MS - elapsed);
    session.emitTimer.unref?.();
  }

  #emitInstallProgress(session: MutableInstallProgress): void {
    if (session.emitTimer) {
      clearTimeout(session.emitTimer);
      session.emitTimer = null;
    }
    session.lastEmittedAt = Date.now();
    for (const listener of this.#installProgressListeners) {
      try { listener(); } catch { /* Advisory notification. */ }
    }
  }

  #mutate<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.#mutationChain.then(operation);
    this.#mutationChain = result.then(() => undefined, () => undefined);
    return result;
  }
}

async function assertPrivateDirectory(path: string): Promise<void> {
  const stats = await lstat(path);
  if (stats.isSymbolicLink() || !stats.isDirectory() || process.platform !== "win32" && (stats.mode & 0o077) !== 0) {
    throw new Error("Managed local deployment directory is not private");
  }
}

function isNotFound(error: unknown): boolean {
  return !!error && typeof error === "object" && "code" in error && error.code === "ENOENT";
}

async function readPrivateLogTail(path: string): Promise<LocalDeploymentLogsSnapshot> {
  const before = await lstat(path);
  if (before.isSymbolicLink() || !before.isFile()) throw new Error("Managed local deployment log is not a regular file");
  assertPrivateMode(before.mode, { label: "Managed local deployment log", maxBytes: LOG_TAIL_BYTES, requirePrivateMode: true });
  const noFollow = process.platform === "win32" ? 0 : constants.O_NOFOLLOW;
  const handle = await open(path, constants.O_RDONLY | noFollow);
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino ||
      !Number.isSafeInteger(opened.size) || opened.size < 0) {
      throw new Error("Managed local deployment log changed while opening");
    }
    assertPrivateMode(opened.mode, { label: "Managed local deployment log", maxBytes: LOG_TAIL_BYTES, requirePrivateMode: true });
    const start = Math.max(0, opened.size - LOG_TAIL_BYTES);
    const length = opened.size - start;
    const data = Buffer.alloc(length);
    try {
      let total = 0;
      while (total < length) {
        const { bytesRead } = await handle.read(data, total, length - total, start + total);
        if (bytesRead === 0) break;
        total += bytesRead;
      }
      const after = await handle.stat();
      if (opened.dev !== after.dev || opened.ino !== after.ino || after.size < start + total) {
        throw new Error("Managed local deployment log changed while reading");
      }
      return { text: new TextDecoder().decode(data.subarray(0, total)), truncated: start > 0 };
    } finally {
      data.fill(0);
    }
  } finally {
    await handle.close();
  }
}

function deploymentPaths(root: string, record: StoredLocalDeploymentRecord) {
  const base = join(root, "deployments", record.id);
  return {
    base,
    binary: join(base, "bin", record.kind === "crackstation"
      ? process.platform === "win32" ? "sliver-crackstation.exe" : "sliver-crackstation"
      : process.platform === "win32" ? "sliver-server.exe" : "sliver-server"),
    profile: join(base, "profile.cfg"),
    serverRoot: join(base, "server-root"),
    workerRoot: join(base, "worker-root"),
    clientRoot: join(base, "client-root"),
  };
}

function releaseTarget(kind: LocalDeploymentKind, os: LocalDeploymentHostOs, arch: string) {
  if (os !== "darwin" && os !== "linux") return null;
  const releaseOs = os;
  const releaseArch = arch === "x64" ? "amd64" : arch;
  if (releaseArch !== "amd64" && releaseArch !== "arm64") return null;
  if (kind === "crackstation" && !(
    releaseOs === "darwin" && releaseArch === "arm64" ||
    releaseOs === "linux" && releaseArch === "amd64"
  )) return null;
  return { artifact: kind === "crackstation" ? "crackstation" : "server", os: releaseOs, arch: releaseArch } as const;
}

function requireReleaseTarget(kind: LocalDeploymentKind, options: LocalDeploymentServiceOptions) {
  const os = hostPlatform(options.platform ?? process.platform);
  if (os === "win32") throw new Error("Local deployment is not supported on Windows yet");
  const target = releaseTarget(kind, os, options.arch ?? process.arch);
  if (!target) throw new Error(`No verified ${kind} release is supported on this host`);
  return target;
}

function catalogHasAsset(catalog: SliverReleaseCatalog, target: NonNullable<ReturnType<typeof releaseTarget>>): boolean {
  return catalog.assets.some((asset) => asset.artifact === target.artifact && asset.os === target.os &&
    asset.arch === target.arch && (target.artifact === "crackstation" ? Boolean(asset.sha256) : Boolean(asset.signature)));
}

function hostPlatform(value: NodeJS.Platform): LocalDeploymentHostOs {
  return value === "darwin" || value === "linux" || value === "win32" ? value : "other";
}

function isCrackstationOwnerMismatch(error: unknown): error is Error {
  return error instanceof Error && error.message.includes("crackstation host is owned by another client identity");
}

function operatorNameFor(id: string, kind: LocalDeploymentKind): string {
  const prefix = kind === "server" ? "local" : kind === "builder" ? "builder" : "crackstation";
  return `slivergui${prefix}${id.replaceAll("-", "")}`;
}

function workerProcessName(record: StoredLocalDeploymentRecord): string {
  return `${record.kind}-${record.id.slice(0, 8)}`;
}

function publicRecord(record: StoredLocalDeploymentRecord): LocalDeploymentRecord {
  const { id, kind, name, mode, status, version, targetName, multiplayerPort,
    createdAt, updatedAt, lastError } = record;
  return { id, kind, name, mode, status, version, targetName, multiplayerPort,
    createdAt, updatedAt, lastError };
}

function remoteTarget(target: InspectedTarget): RemoteWorkerProfileTarget {
  if (target.summary.status !== "connected") throw new Error("No connected Sliver server");
  return { targetDigest: target.digest, targetName: target.summary.name,
    targetEndpoint: target.endpoint, targetPort: target.port,
    managedCloudServer: target.managedCloudServer };
}

function remoteTargetFromBinding(binding: TargetBinding): RemoteWorkerProfileTarget {
  return { targetDigest: binding.digest, targetName: binding.name,
    targetEndpoint: binding.endpoint, targetPort: binding.port,
    managedCloudServer: binding.managedCloudServer };
}

async function runLocalOperator(input: LocalOperatorInput): Promise<Buffer> {
  await mkdir(input.serverRoot, { recursive: true, mode: 0o700 });
  await mkdir(join(input.serverRoot, "client-runtime"), { recursive: true, mode: 0o700 });
  await mkdir(join(input.serverRoot, "operator-export"), { recursive: true, mode: 0o700 });
  const outputPath = input.outputPath;
  await mkdir(dirname(outputPath), { recursive: true, mode: 0o700 });
  try {
    await execFileAsync(input.executable, ["operator", "--name", input.operatorName,
      "--lhost", input.endpointHost, "--lport", String(input.port), "--permissions", input.permission,
      "--save", outputPath, "--output", "file"], {
      cwd: input.serverRoot,
      env: { ...process.env, SLIVER_ROOT_DIR: input.serverRoot,
        SLIVER_CLIENT_ROOT_DIR: join(input.serverRoot, "client-runtime") },
      timeout: 90_000, maxBuffer: 256 * 1024, windowsHide: true,
    });
  } catch {
    throw new Error("The Sliver server could not create a restricted operator profile");
  }
  const loaded = await readBoundedRegularFile(outputPath, {
    label: "New local operator profile", maxBytes: PROFILE_LIMIT, requirePrivateMode: true,
  });
  return loaded.data;
}

function assertProfile(profile: Buffer, operatorName: string, endpointHost: string, port: number): void {
  if (profile.length < 1 || profile.length > PROFILE_LIMIT) throw new Error("Generated operator profile has invalid size");
  const config = parseConfig(profile);
  if (config.operator !== operatorName || config.lhost !== endpointHost || config.lport !== port ||
    config.wg !== undefined) throw new Error("Generated operator profile failed local verification");
}

async function probeServer(profile: Buffer): Promise<void> {
  const config = parseConfig(profile);
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (await canConnectTcp(config.lhost, config.lport)) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!await canConnectTcp(config.lhost, config.lport)) {
    throw new Error("Local Sliver server did not become reachable");
  }
  const client = new SliverClient(config);
  try {
    await client.connect();
  } finally { await client.disconnect().catch(() => undefined); }
}

function canConnectTcp(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port });
    socket.setTimeout(1_000);
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("error", () => { socket.destroy(); resolve(false); });
    socket.once("timeout", () => { socket.destroy(); resolve(false); });
  });
}

async function probeWorker(profile: Buffer, kind: "builder" | "crackstation", name: string,
  isRunning?: () => Promise<boolean>, registrationFailure?: () => Promise<string | null>): Promise<void> {
  const client = new SliverClient(parseConfig(profile));
  try {
    await client.connect();
    const deadline = Date.now() + (kind === "crackstation"
      ? CRACKSTATION_REGISTRATION_TIMEOUT_MS : BUILDER_REGISTRATION_TIMEOUT_MS);
    let consecutiveInactive = 0;
    while (Date.now() < deadline) {
      const failure = await registrationFailure?.();
      if (failure) throw new Error(failure);
      if (kind === "builder") {
        const builders = await client.rpc.builders({}, { signal: AbortSignal.timeout(5_000) });
        if (builders.Builders.some((builder) => builder.Name === name)) return;
      } else {
        const stations = await client.rpc.crackstations({}, { signal: AbortSignal.timeout(5_000) });
        const station = stations.Crackstations.find((candidate) => candidate.Name === name);
        if (station?.HostUUID && station.HashcatVersion &&
          (station.CUDA.length || station.HIP.length || station.OpenCL.length || station.Metal.length)) return;
      }
      if (isRunning) {
        consecutiveInactive = await isRunning() ? 0 : consecutiveInactive + 1;
        if (consecutiveInactive >= 3) {
          throw new Error(kind === "crackstation"
            ? "Crackstation exited before registering; check for a supported hashcat device"
            : "Builder exited before registering with the current server");
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    throw new Error(`${kind === "builder" ? "Builder" : "Crackstation"} did not register with the current server`);
  } finally { await client.disconnect().catch(() => undefined); }
}

async function fileDigest(path: string, label: string, maxBytes: number): Promise<string> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size < 1 || info.size > maxBytes) {
      throw new Error(`${label} is not a valid regular file`);
    }
    const hash = createHash("sha256");
    let received = 0;
    for await (const chunk of file.createReadStream({ autoClose: false })) {
      received += chunk.length;
      if (received > maxBytes) throw new Error(`${label} exceeded its maximum size`);
      hash.update(chunk);
    }
    if (received !== info.size) throw new Error(`${label} changed while reading`);
    return hash.digest("hex");
  } finally { await file.close(); }
}

async function removeOwnedFile(path: string, expectedDigest: string | null, label: string, maxBytes: number): Promise<void> {
  if (!expectedDigest) return;
  try {
    if (await fileDigest(path, label, maxBytes) !== expectedDigest) {
      throw new Error(`${label} changed after installation; removal was stopped`);
    }
    await unlink(path);
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
}

async function removeUnverifiedProfile(path: string): Promise<void> {
  try {
    const parent = await lstat(dirname(path));
    if (!parent.isDirectory() || parent.isSymbolicLink()) {
      throw new Error("Local deployment profile directory changed");
    }
    const file = await lstat(path);
    if (!file.isFile() && !file.isSymbolicLink()) {
      throw new Error("Local deployment profile is not a regular file");
    }
    await unlink(path);
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
}

function digest(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function displayError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : fallback;
  return message.length > 500 ? `${message.slice(0, 497)}...` : message;
}
