import { createHash, randomUUID, timingSafeEqual } from "node:crypto";

import ssh2, { Client, type ClientChannel, type ConnectConfig, type SFTPWrapper, type Stats } from "ssh2";
import { parseConfig } from "sliver-script";

import type {
  RemoteWorkerProfileInput,
  RemoteWorkerProfileProvider,
  RemoteWorkerProfileTarget,
} from "./local-deployment-service.js";

import { buildCrackstationOwnerLookupCommand, parseCrackstationOwnerLookupOutput, CRACKSTATION_OWNER_LOOKUP_OUTPUT_LIMIT } from "./crackstation-owner-lookup.js";

const PROFILE_LIMIT = 4 * 1024 * 1024;
const SSH_CONNECT_TIMEOUT_MS = 15_000;
const SSH_COMMAND_TIMEOUT_MS = 90_000;
const SSH_TRANSFER_TIMEOUT_MS = 30_000;
const DIGEST = /^[a-f0-9]{64}$/u;
const FINGERPRINT = /^SHA256:[A-Za-z0-9+/]{43}$/u;
const USERNAME = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/u;
const OPERATOR_NAME = /^[A-Za-z0-9_.-]{1,100}$/u;
const TEMP_DIRECTORY = /^\/tmp\/\.sliver-gui-operator\.[A-Za-z0-9]{10}$/u;

export interface LocalRemoteProfileSettings {
  readonly host: string;
  readonly port: number;
  readonly username: string;
  readonly hostKeySha256: string;
  readonly privateKey: string | Buffer;
  readonly passphrase?: string | Buffer;
  readonly serverBinaryPath: string;
  readonly serverRootDirectory: string;
}

export interface LocalRemoteProfileProviderOptions {
  readonly createSshClient?: () => Client;
}

interface PrivateSettings extends Omit<LocalRemoteProfileSettings, "privateKey" | "passphrase"> {
  readonly targetDigest: string;
  readonly privateKey: Buffer;
  readonly passphrase?: Buffer;
}

/**
 * Creates a restricted worker operator on an explicitly configured remote
 * server. SSH credentials remain in this main-process instance only and every
 * connection verifies the pinned host key before executing a command.
 */
export class LocalRemoteProfileProvider implements RemoteWorkerProfileProvider {
  readonly #createSshClient: () => Client;
  #settings: PrivateSettings | undefined;

  constructor(options: LocalRemoteProfileProviderOptions = {}) {
    this.#createSshClient = options.createSshClient ?? (() => new Client());
  }

  async configure(targetDigest: string, settings: LocalRemoteProfileSettings): Promise<void> {
    const candidate = normalizeSettings(targetDigest, settings);
    let client: Client | undefined;
    try {
      client = await connect(this.#createSshClient(), candidate);
      await remoteCommand(client, command([
        "test", "-f", candidate.serverBinaryPath,
      ]) + " && " + command(["test", "-x", candidate.serverBinaryPath]) +
        " && " + command(["test", "-d", candidate.serverRootDirectory]), 0, SSH_CONNECT_TIMEOUT_MS);
      this.clear();
      this.#settings = candidate;
    } catch (error) {
      wipeSettings(candidate);
      if (error instanceof RemoteHostKeyError) throw error;
      throw new Error("Could not verify SSH access to the selected Sliver server executable and root");
    } finally {
      client?.end();
    }
  }

  clear(): void {
    if (this.#settings) wipeSettings(this.#settings);
    this.#settings = undefined;
  }

  dispose(): void {
    this.clear();
  }

  async availability(target: RemoteWorkerProfileTarget): Promise<boolean> {
    return !!this.#settings && this.#settings.targetDigest === target.targetDigest;
  }

  async resolveCrackstationOwner(target: RemoteWorkerProfileTarget, hostUUID: string): Promise<string | null> {
    const configured = this.#settings;
    if (!configured || configured.targetDigest !== target.targetDigest) {
      throw new Error("SSH setup is no longer bound to the current server");
    }
    const settings = cloneSettings(configured);
    let client: Client | undefined;
    try {
      const lookup = buildCrackstationOwnerLookupCommand(settings.serverRootDirectory, hostUUID);
      client = await connect(this.#createSshClient(), settings);
      const output = await remoteCommand(client, lookup, CRACKSTATION_OWNER_LOOKUP_OUTPUT_LIMIT, SSH_COMMAND_TIMEOUT_MS)
        .catch(() => { throw new Error("Could not read the existing crackstation owner over SSH; automatic recovery requires a readable SQLite server database and python3 or sqlite3 on the server"); });
      try { return parseCrackstationOwnerLookupOutput(output); }
      finally { output.fill(0); }
    } finally {
      client?.end();
      wipeSettings(settings);
    }
  }

  async create(input: RemoteWorkerProfileInput): Promise<Buffer> {
    const configured = this.#settings;
    if (!configured || configured.targetDigest !== input.targetDigest) {
      throw new Error("SSH setup is no longer bound to the current server");
    }
    if (!OPERATOR_NAME.test(input.operatorName) ||
      (input.permission !== "builder" && input.permission !== "crackstation") ||
      !validEndpoint(input.targetEndpoint) || !validPort(input.targetPort)) {
      throw new Error("Invalid restricted operator request");
    }

    const settings = cloneSettings(configured);
    let client: Client;
    try {
      client = await connect(this.#createSshClient(), settings);
    } catch (error) {
      wipeSettings(settings);
      if (error instanceof RemoteHostKeyError) throw error;
      throw new Error("Could not establish the pinned SSH connection to the current server");
    }
    let directory: string | undefined;
    let outputPath: string | undefined;
    let profile: Buffer | undefined;
    let failure: unknown;
    try {
      const output = await remoteCommand(
        client,
        command(["mktemp", "-d", "/tmp/.sliver-gui-operator.XXXXXXXXXX"]),
        256,
        SSH_CONNECT_TIMEOUT_MS,
      );
      directory = output.toString("utf8").trim();
      output.fill(0);
      if (!TEMP_DIRECTORY.test(directory)) throw new Error("Remote temporary workspace had an unexpected path");
      outputPath = `${directory}/operator-${randomUUID()}.cfg`;
      const clientRoot = `${settings.serverRootDirectory.replace(/\/$/u, "")}/client-runtime`;
      await remoteCommand(client,
        `umask 077; ${command(["mkdir", "-p", clientRoot])} && ${command(["test", "-d", clientRoot])} && ${command(["test", "!", "-L", clientRoot])}`,
        0,
        SSH_CONNECT_TIMEOUT_MS,
      );
      const operatorCommand = `umask 077; ${command([
        "env",
        `SLIVER_ROOT_DIR=${settings.serverRootDirectory}`,
        `SLIVER_CLIENT_ROOT_DIR=${clientRoot}`,
        settings.serverBinaryPath,
        "operator",
        "--name", input.operatorName,
        "--lhost", input.targetEndpoint,
        "--lport", String(input.targetPort),
        "--permissions", input.permission,
        "--save", outputPath,
        "--output", "file",
      ])}`;
      try {
        const commandOutput = await remoteCommand(client, operatorCommand, 64 * 1024, SSH_COMMAND_TIMEOUT_MS);
        commandOutput.fill(0);
      } catch {
        throw new Error("The remote operator command outcome is unknown; inspect the server before retrying");
      }
      profile = await readPrivateProfile(client, outputPath);
      const config = parseConfig(profile);
      if (config.operator !== input.operatorName || config.lhost !== input.targetEndpoint ||
        config.lport !== input.targetPort || config.wg !== undefined) {
        throw new Error("The generated remote operator profile did not match the current server");
      }
    } catch (error) {
      failure = error;
    } finally {
      if (directory && TEMP_DIRECTORY.test(directory)) {
        try {
          if (outputPath) await remoteCommand(client, command(["rm", "-f", outputPath]), 0, SSH_CONNECT_TIMEOUT_MS);
          await remoteCommand(client, command(["rmdir", directory]), 0, SSH_CONNECT_TIMEOUT_MS);
        } catch {
          if (!failure) failure = new Error("Remote temporary operator profile could not be removed");
        }
      }
      client.end();
      wipeSettings(settings);
    }
    if (failure) {
      profile?.fill(0);
      throw failure;
    }
    return profile!;
  }
}

class RemoteHostKeyError extends Error {
  constructor() {
    super("The SSH host key does not match the pinned SHA256 fingerprint");
  }
}

function normalizeSettings(targetDigest: string, input: LocalRemoteProfileSettings): PrivateSettings {
  if (!DIGEST.test(targetDigest)) throw new Error("Invalid current-server identity");
  if (!validEndpoint(input.host) || !validPort(input.port) || !USERNAME.test(input.username) ||
    !FINGERPRINT.test(input.hostKeySha256) || !validRemotePath(input.serverBinaryPath) ||
    !validRemotePath(input.serverRootDirectory)) {
    throw new Error("Invalid remote SSH profile settings");
  }
  const privateKey = Buffer.from(input.privateKey);
  const passphrase = input.passphrase === undefined ? undefined : Buffer.from(input.passphrase);
  try {
    if (privateKey.length < 1 || privateKey.length > 1024 * 1024 || (passphrase?.length ?? 0) > 4096) {
      throw new Error("Invalid remote SSH private key");
    }
    const parsed = ssh2.utils.parseKey(privateKey, passphrase);
    if (parsed instanceof Error || Array.isArray(parsed) || !parsed.isPrivateKey()) {
      throw new Error("Invalid remote SSH private key");
    }
    return {
      targetDigest,
      host: input.host,
      port: input.port,
      username: input.username,
      hostKeySha256: input.hostKeySha256,
      privateKey,
      ...(passphrase ? { passphrase } : {}),
      serverBinaryPath: input.serverBinaryPath,
      serverRootDirectory: input.serverRootDirectory,
    };
  } catch {
    privateKey.fill(0);
    passphrase?.fill(0);
    throw new Error("Invalid remote SSH private key");
  }
}

function cloneSettings(settings: PrivateSettings): PrivateSettings {
  return {
    ...settings,
    privateKey: Buffer.from(settings.privateKey),
    ...(settings.passphrase ? { passphrase: Buffer.from(settings.passphrase) } : {}),
  };
}

function wipeSettings(settings: PrivateSettings): void {
  settings.privateKey.fill(0);
  settings.passphrase?.fill(0);
}

function validEndpoint(value: string): boolean {
  return typeof value === "string" && value.length > 0 && value.length <= 253 && !/[\u0000-\u0020\u007f]/u.test(value);
}

function validPort(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1 && value <= 65535;
}

function validRemotePath(value: string): boolean {
  return typeof value === "string" && value.startsWith("/") && value.length <= 4096 &&
    !/[\u0000-\u001f\u007f]/u.test(value) && !value.split("/").includes("..");
}

function command(argv: readonly string[]): string {
  return argv.map((value) => `'${value.replace(/'/gu, `'\\''`)}'`).join(" ");
}

function connect(client: Client, settings: PrivateSettings): Promise<Client> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let hostKeyMismatch = false;
    const rejectOnce = (error: Error): void => {
      if (settled) return;
      settled = true;
      client.end();
      reject(hostKeyMismatch ? new RemoteHostKeyError() : error);
    };
    client.on("error", (error) => rejectOnce(error));
    client.once("ready", () => {
      if (settled) return;
      settled = true;
      resolve(client);
    });
    const options: ConnectConfig = {
      host: settings.host,
      port: settings.port,
      username: settings.username,
      privateKey: settings.privateKey,
      ...(settings.passphrase ? { passphrase: settings.passphrase } : {}),
      readyTimeout: SSH_CONNECT_TIMEOUT_MS,
      hostVerifier(key: Buffer) {
        const actual = createHash("sha256").update(key).digest();
        const pinned = Buffer.from(settings.hostKeySha256.slice("SHA256:".length), "base64");
        const matches = pinned.length === actual.length && timingSafeEqual(actual, pinned);
        actual.fill(0);
        pinned.fill(0);
        if (!matches) hostKeyMismatch = true;
        return matches;
      },
    };
    try {
      client.connect(options);
    } catch (error) {
      rejectOnce(error instanceof Error ? error : new Error("SSH connection failed"));
    }
  });
}

function remoteCommand(client: Client, shellCommand: string, maximumOutput: number, timeoutMs: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let stream: ClientChannel | undefined;
    const chunks: Buffer[] = [];
    let outputSize = 0;
    const finish = (error?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        for (const chunk of chunks) chunk.fill(0);
        reject(error);
      } else {
        const result = Buffer.concat(chunks, outputSize);
        for (const chunk of chunks) chunk.fill(0);
        resolve(result);
      }
    };
    const timer = setTimeout(() => {
      stream?.close();
      client.end();
      finish(new Error("Remote SSH command timed out"));
    }, timeoutMs);
    client.exec(shellCommand, { pty: false }, (error, channel) => {
      if (error) { finish(new Error("Remote SSH command could not start")); return; }
      stream = channel;
      let exitCode: number | null = null;
      channel.on("data", (chunk: Buffer) => {
        outputSize += chunk.length;
        if (outputSize > maximumOutput) {
          channel.close();
          finish(new Error("Remote SSH command exceeded its output limit"));
        } else {
          chunks.push(Buffer.from(chunk));
        }
      });
      channel.stderr.on("data", () => undefined);
      channel.on("exit", (code: number | null) => { exitCode = code; });
      channel.on("close", () => finish(exitCode === 0 ? undefined : new Error("Remote SSH command failed")));
      channel.on("error", () => finish(new Error("Remote SSH command failed")));
    });
  });
}

async function readPrivateProfile(client: Client, path: string): Promise<Buffer> {
  let timedOut = false;
  let allocated: Buffer | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const operation = readPrivateProfileInner(client, path, (buffer) => { allocated = buffer; }).then((profile) => {
    if (timedOut) {
      profile.fill(0);
      throw new Error("Remote operator profile transfer timed out");
    }
    return profile;
  });
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      allocated?.fill(0);
      client.end();
      reject(new Error("Remote operator profile transfer timed out"));
    }, SSH_TRANSFER_TIMEOUT_MS);
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function readPrivateProfileInner(client: Client, path: string, onAllocate: (buffer: Buffer) => void): Promise<Buffer> {
  const sftp = await new Promise<SFTPWrapper>((resolve, reject) => {
    client.sftp((error, wrapper) => error ? reject(new Error("Could not open SSH file transfer")) : resolve(wrapper));
  });
  let handle: Buffer | undefined;
  let result: Buffer | undefined;
  try {
    handle = await new Promise<Buffer>((resolve, reject) => {
      sftp.open(path, "r", (error, value) => error ? reject(new Error("Could not open remote operator profile")) : resolve(value));
    });
    const before = await fstat(sftp, handle);
    assertPrivateFile(before);
    result = Buffer.alloc(before.size);
    onAllocate(result);
    let position = 0;
    while (position < result.length) {
      const bytesRead = await new Promise<number>((resolve, reject) => {
        sftp.read(handle!, result!, position, result!.length - position, position,
          (error, count) => error ? reject(new Error("Could not read remote operator profile")) : resolve(count));
      });
      if (bytesRead < 1) throw new Error("Remote operator profile ended unexpectedly");
      position += bytesRead;
    }
    const after = await fstat(sftp, handle);
    if (before.size !== after.size || before.mode !== after.mode || before.mtime !== after.mtime ||
      before.uid !== after.uid || before.gid !== after.gid) {
      throw new Error("Remote operator profile changed during transfer");
    }
    const completed = result;
    result = undefined;
    return completed;
  } finally {
    result?.fill(0);
    if (handle) {
      const opened = handle;
      await new Promise<void>((resolve) => sftp.close(opened, () => resolve()));
    }
    sftp.end();
  }
}

function fstat(sftp: SFTPWrapper, handle: Buffer): Promise<Stats> {
  return new Promise((resolve, reject) => {
    sftp.fstat(handle, (error, stats) => error ? reject(new Error("Could not inspect remote operator profile")) : resolve(stats));
  });
}

function assertPrivateFile(stats: Stats): void {
  if ((stats.mode & 0o170000) !== 0o100000 || (stats.mode & 0o077) !== 0 ||
    stats.size < 1 || stats.size > PROFILE_LIMIT) {
    throw new Error("Remote operator profile is not a private regular file");
  }
}
