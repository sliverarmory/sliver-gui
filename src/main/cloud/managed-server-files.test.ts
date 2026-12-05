// @vitest-environment node

import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";

import type { Client, ClientChannel, ConnectConfig } from "ssh2";
import { describe, expect, it, vi } from "vitest";

import { ManagedServerFiles, type ManagedServerFileInput } from "./managed-server-files.js";

const deploymentId = "8e577480-5dc2-4dde-aa58-23c8f1770627";
const hostKey = Buffer.from("managed server host key", "utf8");
const hostKeySha256 = `SHA256:${createHash("sha256").update(hostKey).digest("base64").replace(/=+$/u, "")}`;
const input: ManagedServerFileInput = {
  deploymentId,
  ssh: {
    host: "203.0.113.10",
    port: 22,
    username: "ubuntu",
    privateKey: "private key fixture",
    hostKeySha256,
  },
};

describe("ManagedServerFiles", () => {
  it("reads a bounded log tail through pinned, privileged SSH", async () => {
    const host = new FakeSshHost();
    host.reply(Buffer.from("\x1b[36mINFO\x1b[0m ready\n", "utf8"));
    const files = new ManagedServerFiles({ createSshClient: () => host.asClient() });

    expect(await files.readLogs(input)).toEqual({
      text: "\x1b[36mINFO\x1b[0m ready\n",
      truncated: false,
    });
    expect(host.commands[0]).toContain("'sudo' '-n' 'sh' '-c'");
    expect(host.commands[0]).toContain(`/var/lib/sliver-gui/${deploymentId}/server/logs/sliver.log`);
    expect(host.commands[0]).toContain("tail -c");
    expect(host.ended).toBe(true);
  });

  it("marks large logs as truncated and returns only the final 128 KiB", async () => {
    const host = new FakeSshHost();
    host.reply(Buffer.from(`z${"x".repeat(128 * 1024)}`, "utf8"));
    const files = new ManagedServerFiles({ createSshClient: () => host.asClient() });

    const snapshot = await files.readLogs(input);
    expect(snapshot.truncated).toBe(true);
    expect(snapshot.text).toBe("x".repeat(128 * 1024));
  });

  it("reads the private configuration with a content revision", async () => {
    const host = new FakeSshHost();
    const text = "multiplayer:\n  lhost: 0.0.0.0\n";
    host.reply(Buffer.from(text, "utf8"));
    const files = new ManagedServerFiles({ createSshClient: () => host.asClient() });

    expect(await files.readConfig(input)).toEqual({
      text,
      expectedSha256: createHash("sha256").update(text).digest("hex"),
    });
    expect(host.commands[0]).toContain(`/var/lib/sliver-gui/${deploymentId}/server/configs/server.yaml`);
    expect(host.commands[0]).toContain("'sudo' '-n'");
  });

  it("rejects configurations larger than 64 KiB", async () => {
    const host = new FakeSshHost();
    host.reply(Buffer.alloc(64 * 1024 + 1, 65));
    const files = new ManagedServerFiles({ createSshClient: () => host.asClient() });

    await expect(files.readConfig(input)).rejects.toThrow("exceeds the editor size limit");
  });

  it("streams the edited text to a root-only temp file and compares before atomic rename", async () => {
    const host = new FakeSshHost();
    host.reply(Buffer.alloc(0));
    const files = new ManagedServerFiles({ createSshClient: () => host.asClient() });
    const text = "name: 'quoted'\n";
    const expectedSha256 = "a".repeat(64);

    await expect(files.saveConfig({ ...input, text, expectedSha256 })).resolves.toEqual({
      expectedSha256: createHash("sha256").update(text).digest("hex"),
    });
    expect(host.inputs).toEqual([text]);
    expect(host.commands[0]).toContain("'sudo' '-n' 'sh' '-c'");
    expect(host.commands[0]).toContain("flock -x 9");
    expect(host.commands[0]).toContain("umask 077");
    expect(host.commands[0]).toContain("mktemp");
    expect(host.commands[0]).toContain("mv -fT");
    expect(host.commands[0]).toContain(`/var/lib/sliver-gui/${deploymentId}/server/configs/server.yaml`);
    expect(host.commands[0]).not.toContain(text);
  });

  it("reports a stale revision without replacing the remote configuration", async () => {
    const host = new FakeSshHost();
    host.reply(Buffer.alloc(0), 42);
    const files = new ManagedServerFiles({ createSshClient: () => host.asClient() });

    await expect(files.saveConfig({ ...input, text: "changed: true\n", expectedSha256: "a".repeat(64) }))
      .rejects.toThrow("changed. Reload it before saving");
  });

  it("rejects an unpinned or changed host key before executing commands", async () => {
    const createSshClient = vi.fn(() => new FakeSshHost().asClient());
    const files = new ManagedServerFiles({ createSshClient });
    await expect(files.readLogs({ ...input, ssh: { host: "203.0.113.10", username: "ubuntu", privateKey: "key" } }))
      .rejects.toThrow("pinned managed server SSH target");
    expect(createSshClient).not.toHaveBeenCalled();

    const host = new FakeSshHost(Buffer.from("another server key", "utf8"));
    const mismatched = new ManagedServerFiles({ createSshClient: () => host.asClient() });
    await expect(mismatched.readLogs(input)).rejects.toThrow("host key did not match");
    expect(host.commands).toEqual([]);
  });

  it("rejects invalid deployment IDs before opening SSH", async () => {
    const createSshClient = vi.fn(() => new FakeSshHost().asClient());
    const files = new ManagedServerFiles({ createSshClient });
    await expect(files.readConfig({ ...input, deploymentId: "../../other" })).rejects.toThrow("Invalid managed server identity");
    expect(createSshClient).not.toHaveBeenCalled();
  });
});

class FakeSshHost extends EventEmitter {
  readonly commands: string[] = [];
  readonly inputs: string[] = [];
  ended = false;
  #responses: Array<{ readonly stdout: Buffer; readonly exitCode: number }> = [];

  constructor(private readonly presentedHostKey: Buffer = hostKey) {
    super();
  }

  asClient(): Client {
    return this as unknown as Client;
  }

  reply(stdout: Buffer, exitCode = 0): void {
    this.#responses.push({ stdout, exitCode });
  }

  connect(config: ConnectConfig): this {
    queueMicrotask(() => {
      const verifier = config.hostVerifier as unknown as ((key: Buffer) => boolean) | undefined;
      const accepted = verifier?.(this.presentedHostKey);
      if (accepted === false) this.emit("error", new Error("Host key mismatch"));
      else this.emit("ready");
    });
    return this;
  }

  exec(command: string, callback: (error: Error | undefined, stream?: ClientChannel) => void): this {
    this.commands.push(command);
    const response = this.#responses.shift() ?? { stdout: Buffer.alloc(0), exitCode: 0 };
    const channel = new FakeChannel(response, (value) => this.inputs.push(value));
    callback(undefined, channel as unknown as ClientChannel);
    return this;
  }

  end(): this {
    this.ended = true;
    return this;
  }

  destroy(): this {
    this.ended = true;
    return this;
  }
}

class FakeChannel extends EventEmitter {
  readonly stderr = new EventEmitter();

  constructor(
    private readonly response: { readonly stdout: Buffer; readonly exitCode: number },
    private readonly captureInput: (value: string) => void,
  ) {
    super();
  }

  end(data?: Buffer): void {
    this.captureInput(data?.toString("utf8") ?? "");
    queueMicrotask(() => {
      if (this.response.stdout.length > 0) this.emit("data", this.response.stdout);
      this.emit("exit", this.response.exitCode);
      this.emit("close");
    });
  }

  close(): void {
    this.emit("close");
  }
}
