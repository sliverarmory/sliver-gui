// @vitest-environment node

import { appendFile, chmod, mkdir, mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import { SliverClient } from "sliver-script";

import { LocalDeploymentService, type LocalDeploymentProcessSpec } from "./local-deployment-service.js";
import type { SliverReleaseCatalog } from "./sliver-release-download.js";
import type { SliverReleaseTarget } from "../shared/release-contracts.js";
import { createLocalWorkerRegistrationMonitor } from "./local-worker-registration.js";

const roots: string[] = [];
const OWNERSHIP_ERROR = "Crackstation registration failed: PermissionDenied: crackstation host is owned by another client identity";

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("local worker registration diagnostics", () => {
  it("fails create and restart immediately through the real service probe with only fresh registration errors", async () => {
    vi.spyOn(SliverClient.prototype, "connect").mockImplementation(async function (this: SliverClient) { return this; });
    vi.spyOn(SliverClient.prototype, "disconnect").mockResolvedValue();
    const fixture = await createServiceFixture();
    fixture.startupLog = "failed to register builder: rpc error: code = PermissionDenied desc = Token has insufficient permissions\n";
    const preflight = await fixture.service.preflight({ kind: "builder" });
    if (!preflight.ok || !preflight.value.targetToken) throw new Error("Missing worker target");
    const created = await fixture.service.create({ kind: "builder", requestId: randomUUID(), name: "Registration regression",
      mode: "app", expectedRevision: 0, targetToken: preflight.value.targetToken });
    expect(created).toEqual({ ok: false, error: "Builder registration failed: PermissionDenied: Token has insufficient permissions" });
    let snapshot = await fixture.service.getSnapshot();
    if (!snapshot.ok || !snapshot.value.records[0]) throw new Error("Missing failed deployment");
    const record = snapshot.value.records[0];
    expect(record.status).toBe("failed");
    expect(fixture.stopped).toEqual([record.id]);

    fixture.startupLog = "failed to register builder: rpc error: code = Unauthenticated desc = Authentication failure\n";
    const started = await fixture.service.start({ id: record.id, expectedRevision: snapshot.value.revision });
    expect(started).toEqual({ ok: false, error: "Builder registration failed: Unauthenticated: Authentication failure" });
    expect(fixture.stopped).toEqual([record.id, record.id]);
    snapshot = await fixture.service.getSnapshot();
    expect(snapshot).toMatchObject({ ok: true, value: { records: [{ status: "stopped",
      lastError: "Builder registration failed: Unauthenticated: Authentication failure" }] } });
  });

  it("reports the observed ownership rejection when the log is first created after startup", async () => {
    const fixture = await createFixture();
    const monitor = await createLocalWorkerRegistrationMonitor(fixture.options);
    expect(await monitor.checkFailure()).toBeNull();
    await fixture.write(ownershipLine());
    expect(await monitor.checkFailure()).toBe(OWNERSHIP_ERROR);
  });

  it("ignores errors left by the previous startup and reports a fresh repeated rejection", async () => {
    const fixture = await createFixture();
    await fixture.write(ownershipLine());
    const monitor = await createLocalWorkerRegistrationMonitor(fixture.options);
    expect(await monitor.checkFailure()).toBeNull();
    await appendFile(fixture.logPath, 'time=now level=INFO msg="Connecting to Sliver"\n');
    expect(await monitor.checkFailure()).toBeNull();
    await appendFile(fixture.logPath, ownershipLine());
    expect(await monitor.checkFailure()).toBe(OWNERSHIP_ERROR);
  });

  it("does not treat a pre-start incomplete line as a new failure", async () => {
    const fixture = await createFixture();
    const error = ownershipLine();
    await fixture.write(error.slice(0, 40));
    const monitor = await createLocalWorkerRegistrationMonitor(fixture.options);
    await appendFile(fixture.logPath, error.slice(40));
    expect(await monitor.checkFailure()).toBeNull();
    await appendFile(fixture.logPath, error);
    expect(await monitor.checkFailure()).toBe(OWNERSHIP_ERROR);
  });

  it("waits for a complete new error line across multiple writes", async () => {
    const fixture = await createFixture();
    const monitor = await createLocalWorkerRegistrationMonitor(fixture.options);
    const error = ownershipLine();
    await fixture.write(error.slice(0, 70));
    expect(await monitor.checkFailure()).toBeNull();
    await appendFile(fixture.logPath, error.slice(70, -1));
    expect(await monitor.checkFailure()).toBeNull();
    await appendFile(fixture.logPath, "\n");
    expect(await monitor.checkFailure()).toBe(OWNERSHIP_ERROR);
  });

  it.each(["Unavailable", "DeadlineExceeded", "Canceled", "Internal"])("keeps retrying %s registration failures", async (code) => {
    const fixture = await createFixture();
    const monitor = await createLocalWorkerRegistrationMonitor(fixture.options);
    await fixture.write(streamLine(code, "temporary failure"));
    expect(await monitor.checkFailure()).toBeNull();
  });

  it.each([
    ["AlreadyExists", "crackstation already running on host"],
    ["InvalidArgument", "invalid host uuid"],
    ["InvalidArgument", "invalid host UUID"],
  ])("preserves the terminal %s diagnostic %s", async (code, description) => {
    const fixture = await createFixture();
    const monitor = await createLocalWorkerRegistrationMonitor(fixture.options);
    await fixture.write(streamLine(code, description));
    expect(await monitor.checkFailure()).toBe(`Crackstation registration failed: ${code}: ${description}`);
  });

  it("only returns allowlisted messages and never arbitrary RPC descriptions or log context", async () => {
    const fixture = await createFixture();
    const monitor = await createLocalWorkerRegistrationMonitor(fixture.options);
    await fixture.write(streamLine("Unauthenticated", "private_key=SECRET token=SECRET"));
    expect(await monitor.checkFailure()).toBe("Crackstation registration failed: Unauthenticated. Check the worker logs for details");
    await appendFile(fixture.logPath, streamLine("Unauthenticated", "Authentication failure"));
    expect(await monitor.checkFailure()).toBe("Crackstation registration failed: Unauthenticated: Authentication failure");
  });

  it("reports a terminal authentication failure before the registration stream opens", async () => {
    const fixture = await createFixture();
    const monitor = await createLocalWorkerRegistrationMonitor(fixture.options);
    await fixture.write('time=2026-12-18T09:24:00Z level=ERROR source=crackstation.go:899 msg="Connection to server failed" err="rpc error: code = Unauthenticated desc = Authentication failure"\n');
    expect(await monitor.checkFailure()).toBe("Crackstation registration failed: Unauthenticated: Authentication failure");
  });

  it("ignores unrelated task errors and supports builder registration messages", async () => {
    const fixture = await createFixture("builder");
    const monitor = await createLocalWorkerRegistrationMonitor(fixture.options);
    await fixture.write('level=error msg="task failure" err="rpc error: code = PermissionDenied desc = Token has insufficient permissions"\n');
    expect(await monitor.checkFailure()).toBeNull();
    await appendFile(fixture.logPath, "level=error failed to register builder: rpc error: code = PermissionDenied desc = Token has insufficient permissions\n");
    expect(await monitor.checkFailure()).toBe("Builder registration failed: PermissionDenied: Token has insufficient permissions");
  });

  it("rebaselines a replaced log instead of replaying preexisting replacement content", async () => {
    const fixture = await createFixture();
    await fixture.write("previous startup\n");
    const monitor = await createLocalWorkerRegistrationMonitor(fixture.options);
    await rename(fixture.logPath, `${fixture.logPath}.old`);
    await fixture.write(ownershipLine());
    expect(await monitor.checkFailure()).toBeNull();
    await appendFile(fixture.logPath, ownershipLine());
    expect(await monitor.checkFailure()).toBe(OWNERSHIP_ERROR);
  });

  it("rebaselines after truncation and reads later complete lines", async () => {
    const fixture = await createFixture();
    await fixture.write(`${"x".repeat(512)}\n`);
    const monitor = await createLocalWorkerRegistrationMonitor(fixture.options);
    await fixture.write(ownershipLine());
    expect(await monitor.checkFailure()).toBeNull();
    await appendFile(fixture.logPath, ownershipLine());
    expect(await monitor.checkFailure()).toBe(OWNERSHIP_ERROR);
  });

  it("bounds backlog reads and ignores oversized partial lines", async () => {
    const fixture = await createFixture();
    const monitor = await createLocalWorkerRegistrationMonitor(fixture.options);
    await fixture.write(`${"x".repeat(256 * 1024)}\n${ownershipLine()}`);
    expect(await monitor.checkFailure()).toBe(OWNERSHIP_ERROR);

    const next = await createLocalWorkerRegistrationMonitor(fixture.options);
    await appendFile(fixture.logPath, "x".repeat(20 * 1024));
    expect(await next.checkFailure()).toBeNull();
    await appendFile(fixture.logPath, `${ownershipLine()}${ownershipLine()}`);
    expect(await next.checkFailure()).toBe(OWNERSHIP_ERROR);
  });

  it("rejects symlinked logs and directories before reading their contents", async () => {
    const fixture = await createFixture();
    await mkdir(fixture.options.workerRootDirectory, { mode: 0o700 });
    const outside = join(fixture.options.deploymentDirectory, "outside.log");
    await writeFile(outside, ownershipLine(), { mode: 0o600 });
    await symlink(outside, fixture.logPath);
    await expect(createLocalWorkerRegistrationMonitor(fixture.options)).rejects.toThrow("could not be inspected safely");
    await rm(fixture.options.workerRootDirectory, { recursive: true });
    const outsideDirectory = join(fixture.options.deploymentDirectory, "outside");
    await mkdir(outsideDirectory, { mode: 0o700 });
    await symlink(outsideDirectory, fixture.options.workerRootDirectory);
    await expect(createLocalWorkerRegistrationMonitor(fixture.options)).rejects.toThrow("could not be inspected safely");
  });

  it.skipIf(process.platform === "win32")("rejects public logs at capture and if permissions change after startup", async () => {
    const fixture = await createFixture();
    await fixture.write("startup\n");
    await chmod(fixture.logPath, 0o644);
    await expect(createLocalWorkerRegistrationMonitor(fixture.options)).rejects.toThrow("could not be inspected safely");
    await chmod(fixture.logPath, 0o600);
    const monitor = await createLocalWorkerRegistrationMonitor(fixture.options);
    await appendFile(fixture.logPath, ownershipLine());
    await chmod(fixture.logPath, 0o644);
    await expect(monitor.checkFailure()).rejects.toThrow("could not be inspected safely");
    await chmod(fixture.logPath, 0o600);
    await chmod(fixture.options.workerRootDirectory, 0o755);
    await expect(monitor.checkFailure()).rejects.toThrow("could not be inspected safely");
  });
});

async function createServiceFixture() {
  const root = await mkdtemp(join(tmpdir(), "sliver-registration-service-"));
  roots.push(root);
  const fixture = { startupLog: "", stopped: [] as string[], service: null as unknown as LocalDeploymentService };
  const catalog: SliverReleaseCatalog = { version: "v1.7.9", assets: [{
    artifact: "server", os: "darwin", arch: "arm64", fileName: "sliver-server_darwin-arm64", size: 20,
    downloadUrl: "https://example.invalid/server", sha256: null,
    signature: { fileName: "server.minisig", size: 100, downloadUrl: "https://example.invalid/signature" },
  }] };
  const downloader = {
    async latestRelease() { return catalog; },
    async stagePrivate(_target: SliverReleaseTarget, destination: string) {
      await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
      await writeFile(destination, "verified binary", { mode: 0o700 });
      return { version: "v1.7.9", fileName: "sliver-server", path: destination, size: 15 };
    },
  };
  const profile = (operator: string) => Buffer.from(JSON.stringify({ operator, lhost: "127.0.0.1", lport: 31337,
    ca_certificate: "SERVER-CA", certificate: "CLIENT-CERTIFICATE", private_key: "CLIENT-PRIVATE-KEY", token: "token" }));
  fixture.service = await LocalDeploymentService.create({
    rootDirectory: root, operatorConfigDirectory: join(root, "configs"), platform: "darwin", arch: "arm64",
    releaseDownloader: downloader, crackstationReleaseDownloader: downloader,
    copyActiveConfig: async () => ({ configName: "Lab", configBytes: profile("operator") }),
    remoteProfileProvider: {
      availability: async () => true,
      create: async (input) => profile(input.operatorName),
    },
    processManager: {
      async start(spec: LocalDeploymentProcessSpec) {
        const path = join(spec.cwd, "worker-root", "logs", "sliver.log");
        await mkdir(dirname(path), { recursive: true, mode: 0o700 });
        await appendFile(path, fixture.startupLog, { mode: 0o600 });
      },
      async stop(id) { fixture.stopped.push(id); },
      async inspect() { return { running: true }; },
      async remove() {},
      async stopAppScoped() {},
    },
  });
  fixture.service.setTargetSource(17);
  return fixture;
}

async function createFixture(kind: "builder" | "crackstation" = "crackstation") {
  const deploymentDirectory = await mkdtemp(join(tmpdir(), "sliver-worker-registration-"));
  roots.push(deploymentDirectory);
  const workerRootDirectory = join(deploymentDirectory, "worker-root");
  const logPath = kind === "crackstation"
    ? join(workerRootDirectory, "crackstation.log")
    : join(workerRootDirectory, "logs", "sliver.log");
  return {
    options: { kind, deploymentDirectory, workerRootDirectory },
    logPath,
    async write(text: string) {
      await mkdir(dirname(logPath), { recursive: true, mode: 0o700 });
      await writeFile(logPath, text, { mode: 0o600 });
    },
  };
}

function ownershipLine(): string {
  return streamLine("PermissionDenied", "crackstation host is owned by another client identity");
}

function streamLine(code: string, description: string): string {
  return `time=2026-12-18T09:24:00Z level=INFO source=crackstation.go:1035 msg="Crackstation event stream closed" err="rpc error: code = ${code} desc = ${description}"\n`;
}
