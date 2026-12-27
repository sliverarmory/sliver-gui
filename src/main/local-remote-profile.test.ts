import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";

import { type Client, type ConnectConfig, type SFTPWrapper, type Stats } from "ssh2";
import { describe, expect, it } from "vitest";

import { generateEd25519SshKeyPair } from "./cloud/ssh-key-generator.js";
import { LocalRemoteProfileProvider } from "./local-remote-profile.js";

const HOST_KEY = Buffer.from("test ssh host key bytes");
const HOST_FINGERPRINT = `SHA256:${createHash("sha256").update(HOST_KEY).digest("base64").replace(/=+$/u, "")}`;
const TARGET_DIGEST = "a".repeat(64);
const TEMP_DIRECTORY = "/tmp/.sliver-gui-operator.abcdefghij";

interface FakeSshState {
  readonly commands: string[];
  readonly connections: ConnectConfig[];
  profile: Buffer;
  profileMode?: number;
  rejectHostKey?: boolean;
  ownerOutput?: string;
  ownerExitCode?: number;
}

class FakeChannel extends EventEmitter {
  readonly stderr = new EventEmitter();

  close(): void {
    this.emit("close");
  }
}

class FakeClient extends EventEmitter {
  constructor(private readonly state: FakeSshState) { super(); }

  connect(options: ConnectConfig): this {
    this.state.connections.push(options);
    const verifier = options.hostVerifier as unknown as ((key: Buffer) => boolean) | undefined;
    const accepted = verifier?.(this.state.rejectHostKey ? Buffer.from("other host") : HOST_KEY) ?? false;
    queueMicrotask(() => accepted ? this.emit("ready") : this.emit("error", new Error("Host verification failed")));
    return this;
  }

  exec(command: string, _options: unknown, callback: (error: Error | undefined, channel: FakeChannel) => void): void {
    this.state.commands.push(command);
    const channel = new FakeChannel();
    callback(undefined, channel);
    queueMicrotask(() => {
      if (command.includes("12345678-1234-1234-1234-123456789abc")) channel.emit("data", Buffer.from(this.state.ownerOutput ?? ""));
      if (command.includes("mktemp")) channel.emit("data", Buffer.from(`${TEMP_DIRECTORY}\n`));
      if (this.state.ownerExitCode) channel.stderr.emit("data", Buffer.from("private database details"));
      channel.emit("exit", command.includes("12345678-1234-1234-1234-123456789abc") ? this.state.ownerExitCode ?? 0 : 0);
      channel.emit("close");
    });
  }

  sftp(callback: (error: Error | undefined, wrapper: SFTPWrapper) => void): void {
    const state = this.state;
    const stats = (): Stats => ({
      mode: state.profileMode ?? 0o100600,
      size: state.profile.length,
      uid: 501,
      gid: 20,
      mtime: 100,
    } as Stats);
    const wrapper = {
      open(_path: string, _mode: string, done: (error: Error | undefined, handle: Buffer) => void) {
        done(undefined, Buffer.from("fake-handle"));
      },
      fstat(_handle: Buffer, done: (error: Error | undefined, value: Stats) => void) {
        done(undefined, stats());
      },
      read(_handle: Buffer, buffer: Buffer, offset: number, length: number, position: number,
        done: (error: Error | undefined, count: number, value: Buffer, next: number) => void) {
        const count = state.profile.copy(buffer, offset, position, position + length);
        done(undefined, count, buffer, position + count);
      },
      close(_handle: Buffer, done: () => void) { done(); },
      end() { return; },
    } as unknown as SFTPWrapper;
    callback(undefined, wrapper);
  }

  end(): this { return this; }
}

function settings(privateKey: string) {
  return {
    host: "example.test",
    port: 22,
    username: "operator",
    hostKeySha256: HOST_FINGERPRINT,
    privateKey,
    serverBinaryPath: "/opt/sliver's server/sliver-server",
    serverRootDirectory: "/srv/sliver root",
  };
}

function target() {
  return {
    targetDigest: TARGET_DIGEST,
    targetName: "active",
    targetEndpoint: "example.test",
    targetPort: 31337,
    managedCloudServer: null,
  };
}

describe("LocalRemoteProfileProvider", () => {
  it("pins SSH identity, binds setup to the active config, and generates a restricted profile", async () => {
    const state: FakeSshState = {
      commands: [],
      connections: [],
      profile: Buffer.from(JSON.stringify({
        operator: "local_builder_123", lhost: "example.test", lport: 31337,
        ca_certificate: "ca", certificate: "cert", private_key: "key", token: "token",
      })),
    };
    const key = (await generateEd25519SshKeyPair()).privateKey;
    const provider = new LocalRemoteProfileProvider({ createSshClient: () => new FakeClient(state) as unknown as Client });

    await provider.configure(TARGET_DIGEST, settings(key));
    expect(await provider.availability(target())).toBe(true);
    expect(await provider.availability({ ...target(), targetDigest: "b".repeat(64) })).toBe(false);
    const profile = await provider.create({ ...target(), operatorName: "local_builder_123", permission: "builder" });
    expect(profile).toEqual(state.profile);
    expect(state.commands.some((value) => value.includes("'--permissions' 'builder'"))).toBe(true);
    expect(state.commands.some((value) => value.includes("'mkdir' '-p' '/srv/sliver root/client-runtime'"))).toBe(true);
    expect(state.commands.some((value) => value.includes("'/opt/sliver'\\''s server/sliver-server'"))).toBe(true);
    expect(state.commands.some((value) => value.includes("'rm' '-f'"))).toBe(true);
    expect(state.commands.some((value) => value.includes("'rmdir'"))).toBe(true);
    const copiedKey = state.connections[0]?.privateKey;
    expect(Buffer.isBuffer(copiedKey)).toBe(true);
    provider.clear();
    expect(await provider.availability(target())).toBe(false);
    expect((copiedKey as Buffer).every((byte) => byte === 0)).toBe(true);
    profile.fill(0);
    state.profile.fill(0);
  });

  it("reads the exact persisted host owner through the configured pinned SSH connection", async () => {
    const state: FakeSshState = { commands: [], connections: [], profile: Buffer.alloc(0),
      ownerOutput: JSON.stringify({ operatorName: "sliverguicrackstation_old" }) };
    const key = (await generateEd25519SshKeyPair()).privateKey;
    const provider = new LocalRemoteProfileProvider({ createSshClient: () => new FakeClient(state) as unknown as Client });
    await provider.configure(TARGET_DIGEST, settings(key));
    const hostUUID = "12345678-1234-1234-1234-123456789abc";
    expect(await provider.resolveCrackstationOwner(target(), hostUUID)).toBe("sliverguicrackstation_old");
    expect(state.commands.at(-1)).toContain(hostUUID);
    expect(state.commands.at(-1)).not.toContain("'operator'");
    await expect(provider.resolveCrackstationOwner({ ...target(), targetDigest: "b".repeat(64) }, hostUUID))
      .rejects.toThrow("no longer bound");
    state.ownerOutput = JSON.stringify({ operatorName: null });
    expect(await provider.resolveCrackstationOwner(target(), hostUUID)).toBeNull();
    state.ownerOutput = "private malformed output";
    await expect(provider.resolveCrackstationOwner(target(), hostUUID)).rejects.not.toThrow("private malformed output");
    provider.dispose();
  });

  it("explains SSH recovery prerequisites without exposing command errors or hiding host-key failures", async () => {
    const state: FakeSshState = { commands: [], connections: [], profile: Buffer.alloc(0), ownerExitCode: 1 };
    const key = (await generateEd25519SshKeyPair()).privateKey;
    const provider = new LocalRemoteProfileProvider({ createSshClient: () => new FakeClient(state) as unknown as Client });
    await provider.configure(TARGET_DIGEST, settings(key));
    const hostUUID = "12345678-1234-1234-1234-123456789abc";
    const failed = provider.resolveCrackstationOwner(target(), hostUUID);
    await expect(failed).rejects.toThrow("requires a readable SQLite server database and python3 or sqlite3");
    await expect(failed).rejects.not.toThrow("private database details");
    state.rejectHostKey = true;
    const untrusted = provider.resolveCrackstationOwner(target(), hostUUID);
    await expect(untrusted).rejects.toThrow("SSH host key does not match");
    await expect(untrusted).rejects.not.toThrow("requires a readable SQLite");
    provider.dispose();
  });

  it("rejects a mismatched pinned host key without activating the setup", async () => {
    const state: FakeSshState = { commands: [], connections: [], profile: Buffer.alloc(0), rejectHostKey: true };
    const key = (await generateEd25519SshKeyPair()).privateKey;
    const provider = new LocalRemoteProfileProvider({ createSshClient: () => new FakeClient(state) as unknown as Client });

    await expect(provider.configure(TARGET_DIGEST, settings(key))).rejects.toThrow("host key");
    expect(await provider.availability(target())).toBe(false);
    expect(state.commands).toHaveLength(0);
  });

  it("rejects malformed remote paths before connecting", async () => {
    const state: FakeSshState = { commands: [], connections: [], profile: Buffer.alloc(0) };
    const key = (await generateEd25519SshKeyPair()).privateKey;
    const provider = new LocalRemoteProfileProvider({ createSshClient: () => new FakeClient(state) as unknown as Client });

    await expect(provider.configure(TARGET_DIGEST, { ...settings(key), serverBinaryPath: "/opt/../etc/passwd" }))
      .rejects.toThrow("Invalid remote SSH profile settings");
    expect(state.connections).toHaveLength(0);
  });

  it("rejects a group-readable generated profile and cleans up the remote workspace", async () => {
    const state: FakeSshState = {
      commands: [], connections: [], profileMode: 0o100644,
      profile: Buffer.from(JSON.stringify({ operator: "local_builder_123", lhost: "example.test", lport: 31337,
        ca_certificate: "ca", certificate: "cert", private_key: "key", token: "token" })),
    };
    const key = (await generateEd25519SshKeyPair()).privateKey;
    const provider = new LocalRemoteProfileProvider({ createSshClient: () => new FakeClient(state) as unknown as Client });
    await provider.configure(TARGET_DIGEST, settings(key));

    await expect(provider.create({ ...target(), operatorName: "local_builder_123", permission: "builder" }))
      .rejects.toThrow("private regular file");
    expect(state.commands.some((value) => value.includes("'rm' '-f'"))).toBe(true);
    expect(state.commands.some((value) => value.includes("'rmdir'"))).toBe(true);
    provider.dispose();
    state.profile.fill(0);
  });
});
