import { createHash, timingSafeEqual } from "node:crypto";

import { Client, type ClientChannel, type ConnectConfig } from "ssh2";

import { isUuidV4 } from "../../shared/cloud-deployment-contracts.js";
import type { SliverProvisionSshTarget } from "./sliver-provisioner.js";

const LOG_LIMIT_BYTES = 128 * 1024;
const CONFIG_LIMIT_BYTES = 64 * 1024;
const CONNECT_TIMEOUT_MS = 10_000;
const COMMAND_TIMEOUT_MS = 15_000;
const HOST_KEY_PATTERN = /^SHA256:[A-Za-z0-9+/]{43}$/u;
const SHA256_PATTERN = /^[0-9a-f]{64}$/u;

export interface ManagedServerFileInput {
  readonly deploymentId: string;
  readonly ssh: SliverProvisionSshTarget;
}

export interface ManagedServerLogSnapshot {
  readonly text: string;
  readonly truncated: boolean;
}

export interface ManagedServerConfigSnapshot {
  readonly text: string;
  readonly expectedSha256: string;
}

export interface SaveManagedServerConfigInput extends ManagedServerFileInput, ManagedServerConfigSnapshot {}

export interface ManagedServerFilesOptions {
  readonly createSshClient?: () => Client;
}

/** Main-process access to the private files of a managed Linux Sliver server. */
export class ManagedServerFiles {
  readonly #createSshClient: () => Client;

  constructor(options: ManagedServerFilesOptions = {}) {
    this.#createSshClient = options.createSshClient ?? (() => new Client());
  }

  async readLogs(input: ManagedServerFileInput): Promise<ManagedServerLogSnapshot> {
    const path = managedPaths(input.deploymentId).log;
    return await this.#withSsh(input.ssh, async (client) => {
      const result = await execute(client, privileged(input.ssh.username, [
        "sh", "-c",
        "test ! -L \"$1\" || exit 43; if test -f \"$1\"; then tail -c \"$2\" -- \"$1\"; fi",
        "sh", path, String(LOG_LIMIT_BYTES + 1),
      ]), undefined, LOG_LIMIT_BYTES + 1);
      if (result.exitCode !== 0) {
        result.stdout.fill(0);
        throw new Error("The managed server log could not be read");
      }
      const truncated = result.stdout.length > LOG_LIMIT_BYTES;
      const text = result.stdout.subarray(truncated ? 1 : 0).toString("utf8");
      result.stdout.fill(0);
      return { text, truncated };
    });
  }

  async readConfig(input: ManagedServerFileInput): Promise<ManagedServerConfigSnapshot> {
    const path = managedPaths(input.deploymentId).config;
    return await this.#withSsh(input.ssh, async (client) => {
      const result = await execute(client, privileged(input.ssh.username, [
        "sh", "-c",
        "test -f \"$1\" && test ! -L \"$1\" || exit 43; head -c \"$2\" -- \"$1\"",
        "sh", path, String(CONFIG_LIMIT_BYTES + 1),
      ]), undefined, CONFIG_LIMIT_BYTES + 1);
      if (result.exitCode !== 0) {
        result.stdout.fill(0);
        throw new Error("The managed server configuration could not be read");
      }
      if (result.stdout.length > CONFIG_LIMIT_BYTES) {
        result.stdout.fill(0);
        throw new Error("The managed server configuration exceeds the editor size limit");
      }
      try {
        return {
          text: new TextDecoder("utf-8", { fatal: true }).decode(result.stdout),
          expectedSha256: sha256(result.stdout),
        };
      } finally {
        result.stdout.fill(0);
      }
    });
  }

  async saveConfig(input: SaveManagedServerConfigInput): Promise<{ readonly expectedSha256: string }> {
    const path = managedPaths(input.deploymentId).config;
    if (!SHA256_PATTERN.test(input.expectedSha256)) throw new TypeError("Invalid managed server configuration revision");
    if (typeof input.text !== "string" || input.text.includes("\0")) {
      throw new TypeError("Invalid managed server configuration text");
    }
    const data = Buffer.from(input.text, "utf8");
    if (data.length > CONFIG_LIMIT_BYTES) {
      data.fill(0);
      throw new Error("The managed server configuration exceeds the editor size limit");
    }
    const nextSha256 = sha256(data);
    try {
      await this.#withSsh(input.ssh, async (client) => {
        const result = await execute(client, privileged(input.ssh.username, [
          "sh", "-c", SAVE_CONFIG_SCRIPT, "sh", path, input.expectedSha256,
        ]), data, 0);
        result.stdout.fill(0);
        if (result.exitCode === 42) throw new Error("The managed server configuration changed. Reload it before saving.");
        if (result.exitCode !== 0) throw new Error("The managed server configuration could not be saved");
      });
      return { expectedSha256: nextSha256 };
    } finally {
      data.fill(0);
    }
  }

  async #withSsh<T>(ssh: SliverProvisionSshTarget, operation: (client: Client) => Promise<T>): Promise<T> {
    validateSsh(ssh);
    const client = this.#createSshClient();
    // ssh2 can report an error after an operation has already failed or ended.
    client.on("error", () => undefined);
    try {
      await connectPinned(client, ssh);
      return await operation(client);
    } finally {
      client.end();
    }
  }
}

const SAVE_CONFIG_SCRIPT = [
  "set -eu",
  "umask 077",
  "config=$1",
  "expected=$2",
  "test -f \"$config\" && test ! -L \"$config\" || exit 43",
  "exec 9>\"$config.lock\"",
  "flock -x 9",
  "test -f \"$config\" && test ! -L \"$config\" || exit 43",
  "current=$(sha256sum -- \"$config\")",
  "current=${current%% *}",
  "test \"$current\" = \"$expected\" || exit 42",
  "directory=${config%/*}",
  "temp=$(mktemp \"$directory/.server.yaml.XXXXXXXX\")",
  "trap 'rm -f -- \"$temp\"' EXIT",
  "cat > \"$temp\"",
  "chmod 0600 \"$temp\"",
  "current=$(sha256sum -- \"$config\")",
  "current=${current%% *}",
  "test \"$current\" = \"$expected\" || exit 42",
  "mv -fT -- \"$temp\" \"$config\"",
  "trap - EXIT",
].join("\n");

function managedPaths(deploymentId: string): { readonly log: string; readonly config: string } {
  if (!isUuidV4(deploymentId)) throw new TypeError("Invalid managed server identity");
  const root = `/var/lib/sliver-gui/${deploymentId}/server`;
  return { log: `${root}/logs/sliver.log`, config: `${root}/configs/server.yaml` };
}

function validateSsh(ssh: SliverProvisionSshTarget): void {
  if (!ssh || typeof ssh.host !== "string" || ssh.host.length === 0 ||
      typeof ssh.username !== "string" || !/^[A-Za-z_][A-Za-z0-9_.@-]{0,63}$/u.test(ssh.username) ||
      (ssh.port !== undefined && (!Number.isInteger(ssh.port) || ssh.port < 1 || ssh.port > 65_535)) ||
      typeof ssh.hostKeySha256 !== "string" || !HOST_KEY_PATTERN.test(ssh.hostKeySha256)) {
    throw new TypeError("A pinned managed server SSH target is required");
  }
}

function connectPinned(client: Client, ssh: SliverProvisionSshTarget): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let mismatch = false;
    let verifiedHostKey = false;
    const timer = setTimeout(() => finish(new Error("The managed server SSH connection timed out")), CONNECT_TIMEOUT_MS);
    const finish = (error?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.off("ready", onReady);
      client.off("error", onError);
      client.off("close", onClose);
      if (error) {
        client.destroy();
        reject(error);
      }
      else resolve();
    };
    const onReady = (): void => {
      finish(verifiedHostKey ? undefined : new Error("The managed server SSH host key was not verified"));
    };
    const onError = (): void => finish(new Error(mismatch
      ? "The managed server SSH host key did not match the saved fingerprint"
      : "The managed server SSH connection could not be authenticated"));
    const onClose = (): void => finish(new Error(mismatch
      ? "The managed server SSH host key did not match the saved fingerprint"
      : "The managed server SSH connection closed before authentication"));
    const config: ConnectConfig = {
      host: ssh.host,
      port: ssh.port ?? 22,
      username: ssh.username,
      readyTimeout: CONNECT_TIMEOUT_MS,
      keepaliveInterval: 10_000,
      keepaliveCountMax: 3,
      hostVerifier: (key: Buffer): boolean => {
        const actual = `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/u, "")}`;
        const matches = constantTimeEqual(ssh.hostKeySha256!, actual);
        if (!matches) mismatch = true;
        else verifiedHostKey = true;
        return matches;
      },
      ...(ssh.privateKey === undefined ? {} : { privateKey: ssh.privateKey }),
      ...(ssh.passphrase === undefined ? {} : { passphrase: ssh.passphrase }),
      ...(ssh.password === undefined ? {} : { password: ssh.password }),
    };
    client.once("ready", onReady);
    client.once("error", onError);
    client.once("close", onClose);
    try {
      client.connect(config);
    } catch {
      finish(new Error("The managed server SSH connection could not be started"));
    }
  });
}

function execute(
  client: Client,
  remoteCommand: string,
  input: Buffer | undefined,
  outputLimitBytes: number,
): Promise<{ readonly stdout: Buffer; readonly exitCode: number | null }> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let channel: ClientChannel | undefined;
    let exitCode: number | null = null;
    let stdoutBytes = 0;
    let stderrBytes = 0;
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => {
      finish(new Error("The managed server SSH command timed out"));
      channel?.close();
    }, COMMAND_TIMEOUT_MS);
    const finish = (error?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        for (const chunk of chunks) chunk.fill(0);
        reject(error);
      } else {
        const stdout = Buffer.concat(chunks);
        for (const chunk of chunks) chunk.fill(0);
        resolve({ stdout, exitCode });
      }
    };
    const collect = (chunk: Buffer | string, stdout: boolean): void => {
      if (settled) return;
      const length = Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(chunk, "utf8");
      if ((stdout && stdoutBytes + length > outputLimitBytes) ||
          (!stdout && stderrBytes + length > 4096)) {
        finish(new Error("The managed server SSH output exceeded its limit"));
        channel?.close();
        return;
      }
      if (stdout) {
        stdoutBytes += length;
        const copy = Buffer.isBuffer(chunk) ? Buffer.from(chunk) : Buffer.from(chunk, "utf8");
        chunks.push(copy);
      } else {
        stderrBytes += length;
      }
    };
    client.exec(remoteCommand, (error, stream) => {
      if (error || !stream) {
        finish(new Error("The managed server SSH command could not be started"));
        return;
      }
      if (settled) {
        stream.close();
        return;
      }
      channel = stream;
      stream.on("data", (chunk: Buffer | string) => collect(chunk, true));
      stream.stderr.on("data", (chunk: Buffer | string) => collect(chunk, false));
      stream.once("exit", (code: number | null) => { exitCode = code; });
      stream.once("error", () => finish(new Error("The managed server SSH command failed")));
      stream.once("close", () => finish());
      try {
        stream.end(input);
      } catch {
        finish(new Error("The managed server SSH command could not receive input"));
        stream.close();
      }
    });
  });
}

function privileged(username: string, argv: readonly string[]): string {
  return command(username === "root" ? argv : ["sudo", "-n", ...argv]);
}

function command(argv: readonly string[]): string {
  return argv.map((argument) => `'${argument.replaceAll("'", `'"'"'`)}'`).join(" ");
}

function sha256(value: Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function constantTimeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  try {
    return a.length === b.length && timingSafeEqual(a, b);
  } finally {
    a.fill(0);
    b.fill(0);
  }
}
