// @vitest-environment node

import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import type { SliverClientConfig } from "sliver-script";

import type { SliverReleaseTarget } from "../shared/release-contracts.js";
import type { SliverReleaseCatalog } from "./sliver-release-download.js";
import { LocalDeploymentProcessManager } from "./local-deployment-process.js";
import {
  LocalDeploymentService,
  type LocalDeploymentActiveConfig,
  type LocalDeploymentProcessSpec,
  type LocalOperatorInput,
} from "./local-deployment-service.js";

const dirs: string[] = [];
const SERVER_ASSET: SliverReleaseCatalog["assets"][number] = {
  artifact: "server", os: "darwin", arch: "arm64", fileName: "sliver-server_darwin-arm64",
  size: 20, downloadUrl: "https://example.invalid/server", sha256: null,
  signature: { fileName: "server.minisig", size: 100, downloadUrl: "https://example.invalid/signature" },
};
const CRACK_ASSET: SliverReleaseCatalog["assets"][number] = {
  artifact: "crackstation", os: "darwin", arch: "arm64", fileName: "sliver-crackstation_darwin-arm64",
  size: 20, downloadUrl: "https://example.invalid/crackstation", sha256: "0".repeat(64), signature: null,
};

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("LocalDeploymentService", () => {
  it("reads a bounded private tail of an existing managed server log", async () => {
    const fixture = await createFixture();
    const installed = await fixture.service.create({
      kind: "server", requestId: randomUUID(), expectedRevision: 0,
      name: "Log test", multiplayerPort: 34567, mode: "app",
    });
    if (!installed.ok) throw new Error(installed.error);
    const input = { id: installed.value.id };
    expect(await fixture.service.getLogs(input)).toEqual({ ok: true, value: { text: "", truncated: false } });

    const logsDirectory = join(fixture.started[0]!.cwd, "server-root", "logs");
    await mkdir(logsDirectory, { mode: 0o700 });
    const logPath = join(logsDirectory, "sliver.log");
    await writeFile(logPath, `${"a".repeat(128 * 1024)}\nlatest event\n`, { mode: 0o600 });
    const logs = await fixture.service.getLogs(input);
    expect(logs).toMatchObject({ ok: true, value: { truncated: true } });
    if (!logs.ok) throw new Error(logs.error);
    expect(logs.value.text).toHaveLength(128 * 1024);
    expect(logs.value.text).toContain("latest event\n");

    await rm(logPath);
    const other = join(fixture.root, "private-other.log");
    await writeFile(other, "not a managed server log", { mode: 0o600 });
    await symlink(other, logPath);
    expect(await fixture.service.getLogs(input)).toEqual({ ok: false, error: "Managed local deployment logs could not be read" });
    expect(await fixture.service.getLogs({ id: "../../private-other.log" })).toEqual({ ok: false, error: "Invalid local deployment log request" });
    expect(await fixture.service.getLogs({ id: randomUUID() })).toEqual({ ok: false, error: "Managed local deployment logs are unavailable" });
  });

  it.each(["builder", "crackstation"] as const)("reads only the managed %s log", async (kind) => {
    const fixture = await createFixture({ remoteAvailable: true });
    fixture.service.setTargetSource(17);
    fixture.activeConfig = { configName: "Remote", configBytes: profile("operator", "remote.example", 31337) };
    const preflight = await fixture.service.preflight({ kind });
    if (!preflight.ok || !preflight.value.targetToken) throw new Error("missing worker target token");
    const installed = await fixture.service.create({
      kind, requestId: randomUUID(), expectedRevision: 0,
      name: "Worker log test", targetToken: preflight.value.targetToken, mode: "app",
    });
    if (!installed.ok) throw new Error(installed.error);
    const input = { id: installed.value.id };
    expect(await fixture.service.getLogs(input)).toEqual({ ok: true, value: { text: "", truncated: false } });

    const runtimeRoot = join(fixture.started[0]!.cwd, "worker-root");
    const logPath = kind === "builder"
      ? join(runtimeRoot, "logs", "sliver.log")
      : join(runtimeRoot, "crackstation.log");
    await mkdir(dirname(logPath), { recursive: true, mode: 0o700 });
    await writeFile(logPath, `${kind} ready\n`, { mode: 0o600 });
    expect(await fixture.service.getLogs(input)).toEqual({
      ok: true, value: { text: `${kind} ready\n`, truncated: false },
    });
    if (process.platform !== "win32") {
      await chmod(logPath, 0o644);
      expect(await fixture.service.getLogs(input)).toEqual({
        ok: false, error: "Managed local deployment logs could not be read",
      });
      await chmod(logPath, 0o600);
    }

    await rm(logPath);
    const other = join(fixture.root, `outside-${kind}.log`);
    await writeFile(other, "not a managed worker log", { mode: 0o600 });
    await symlink(other, logPath);
    expect(await fixture.service.getLogs(input)).toEqual({
      ok: false, error: "Managed local deployment logs could not be read",
    });
  });

  it("resolves only the selected server's private YAML config for main-owned editing", async () => {
    const fixture = await createFixture();
    const installed = await fixture.service.create({
      kind: "server", requestId: randomUUID(), expectedRevision: 0,
      name: "Config test", multiplayerPort: 34567, mode: "app",
    });
    if (!installed.ok) throw new Error(installed.error);
    const input = { id: installed.value.id };
    expect(await fixture.service.resolveServerConfigPath(input)).toEqual({
      ok: false, error: "Server config has not been generated yet",
    });
    const configsDirectory = join(fixture.started[0]!.cwd, "server-root", "configs");
    const configPath = join(configsDirectory, "server.yaml");
    await mkdir(configsDirectory, { mode: 0o700 });
    await writeFile(configPath, "logs:\n  level: 4\n", { mode: 0o600 });
    expect(await fixture.service.resolveServerConfigPath(input)).toEqual({ ok: true, value: configPath });
    expect(await fixture.service.resolveServerConfigPath({ id: randomUUID() })).toEqual({
      ok: false, error: "Managed local server config is unavailable",
    });
    expect(await fixture.service.resolveServerConfigPath({ id: "../other/server.yaml" })).toEqual({
      ok: false, error: "Invalid local server config request",
    });

    await rm(configPath);
    const other = join(fixture.root, "other-server.yaml");
    await writeFile(other, "logs:\n  level: 0\n", { mode: 0o600 });
    await symlink(other, configPath);
    expect(await fixture.service.resolveServerConfigPath(input)).toEqual({
      ok: false, error: "Managed local server config could not be opened",
    });
    if (process.platform !== "win32") {
      await rm(configPath);
      await writeFile(configPath, "logs:\n  level: 4\n", { mode: 0o644 });
      expect(await fixture.service.resolveServerConfigPath(input)).toEqual({
        ok: false, error: "Managed local server config could not be opened",
      });
    }
  });

  it.skipIf(!process.env["SLIVER_LOCAL_E2E_BINARY"])("starts and probes disposable real macOS server and workers", async () => {
    const sourceBinary = process.env["SLIVER_LOCAL_E2E_BINARY"];
    const crackBinary = process.env["SLIVER_LOCAL_CRACKSTATION_E2E_BINARY"];
    if (!sourceBinary) throw new Error("Missing opt-in server binary");
    const root = await mkdtemp(join(tmpdir(), "sliver-local-real-test-"));
    dirs.push(root);
    const useLaunchd = process.env["SLIVER_LOCAL_E2E_LAUNCHD"] === "1";
    const nativeProcessManager = useLaunchd
      ? new LocalDeploymentProcessManager({ rootDirectory: join(root, "local"), platform: "darwin",
        homeDirectory: join(root, "home") }) : null;
    const children = new Map<string, ChildProcess>();
    const runtimeLogs = new Map<string, string>();
    const port = await freeLoopbackPort();
    let activeConfig: LocalDeploymentActiveConfig | null = null;
    const stagePrivate = async (target: SliverReleaseTarget, destination: string,
      onProgress: (received: number, total: number) => void) => {
      await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
      await copyFile(target.artifact === "crackstation" ? crackBinary ?? sourceBinary : sourceBinary, destination);
      await chmod(destination, 0o700);
      onProgress(1, 1);
      return { version: "local-test", fileName: "sliver-server", path: destination, size: 1 };
    };
    const service = await LocalDeploymentService.create({
      rootDirectory: join(root, "local"),
      operatorConfigDirectory: join(root, "configs"),
      releaseDownloader: {
        latestRelease: async () => ({ version: "local-test", assets: [SERVER_ASSET] }), stagePrivate,
      },
      crackstationReleaseDownloader: {
        latestRelease: async () => ({ version: "local-test", assets: [CRACK_ASSET] }), stagePrivate,
      },
      copyActiveConfig: async () => {
        if (!activeConfig) throw new Error("No workspace connection");
        return { configName: activeConfig.configName, configBytes: Buffer.from(activeConfig.configBytes) };
      },
      processManager: nativeProcessManager ?? {
        async start(spec) {
          await mkdir(join(spec.cwd, "tmp"), { recursive: true, mode: 0o700 });
          const child = spawn(spec.executable, [...spec.args], {
            cwd: spec.cwd,
            env: { ...process.env, ...spec.environment, TMPDIR: join(spec.cwd, "tmp") },
            stdio: ["ignore", "pipe", "pipe"],
          });
          for (const stream of [child.stdout, child.stderr]) {
            stream?.on("data", (chunk: Buffer) => {
              const prior = runtimeLogs.get(spec.id) ?? "";
              runtimeLogs.set(spec.id, `${prior}${chunk.toString("utf8")}`.slice(-8_000));
            });
          }
          await new Promise<void>((resolve, reject) => {
            child.once("spawn", () => resolve());
            child.once("error", reject);
          });
          children.set(spec.id, child);
        },
        async stop(id) { await stopChild(children.get(id)); children.delete(id); },
        async inspect(id) { return { running: children.get(id)?.exitCode === null }; },
        async remove(id) { await stopChild(children.get(id)); children.delete(id); },
        async stopAppScoped() { await Promise.all([...children.values()].map(stopChild)); children.clear(); },
      },
      platform: "darwin",
      arch: "arm64",
    });
    try {
      const serverRequestId = randomUUID();
      const result = await service.create({
        kind: "server", requestId: serverRequestId, expectedRevision: 0,
        name: "Disposable smoke test", multiplayerPort: port, mode: "app",
      });
      if (!result.ok) throw new Error(result.error);
      expect(result).toMatchObject({ ok: true, value: { kind: "server", status: "running" } });
      const liveProgress = service.getInstallProgress().sessions.find((session) => session.requestId === serverRequestId);
      expect(liveProgress).toMatchObject({ deploymentId: result.value.id, phase: "complete", percent: 100 });
      expect(liveProgress?.chunks.map(({ bytes }) => Buffer.from(bytes).toString("utf8")).join(""))
        .toContain("Checking the server RPC connection.");
      const saved = await readFile(join(root, "configs", `local-server-${result.value.id}.cfg`));
      expect(saved.length).toBeGreaterThan(100);
      activeConfig = { configName: "Disposable smoke test", configBytes: saved };
      service.setTargetSource(17);
      const builderPreflight = await service.preflight({ kind: "builder" });
      if (!builderPreflight.ok || !builderPreflight.value.targetToken) throw new Error("No builder target");
      let snapshot = await service.getSnapshot();
      if (!snapshot.ok) throw new Error(snapshot.error);
      const builder = await service.create({ kind: "builder", requestId: randomUUID(), name: "Disposable builder", mode: "app",
        expectedRevision: snapshot.value.revision, targetToken: builderPreflight.value.targetToken });
      expect(builder).toMatchObject({ ok: true, value: { status: "running" } });
      if (!builder.ok) throw new Error(builder.error);
      if (crackBinary) {
        const crackPreflight = await service.preflight({ kind: "crackstation" });
        if (!crackPreflight.ok || !crackPreflight.value.targetToken) throw new Error("No crackstation target");
        snapshot = await service.getSnapshot();
        if (!snapshot.ok) throw new Error(snapshot.error);
        const crackstation = await service.create({ kind: "crackstation", requestId: randomUUID(), name: "Disposable crackstation",
          mode: "app", expectedRevision: snapshot.value.revision, targetToken: crackPreflight.value.targetToken });
        if (process.env["SLIVER_LOCAL_REQUIRE_CRACKSTATION"] === "1" && !crackstation.ok) {
          throw new Error(`Strict Crackstation registration failed: ${crackstation.error}\n${[...runtimeLogs.values()].join("\n").slice(-6_000)}`);
        }
        if (!crackstation.ok) {
          const output = [...runtimeLogs.values()].join("\n");
          if (!output.includes("no devices!")) {
            throw new Error(`${crackstation.error}\n${output.slice(-6_000)}`);
          }
          expect(crackstation.error).toContain("hashcat device");
        } else {
          expect(crackstation.value.status).toBe("running");
        }
      }
      snapshot = await service.getSnapshot();
      if (!snapshot.ok) throw new Error(snapshot.error);
      const stopped = await service.stop({ id: result.value.id, expectedRevision: snapshot.value.revision });
      expect(stopped).toMatchObject({ ok: true, value: { status: "stopped" } });
    } finally {
      if (nativeProcessManager) {
        const snapshot = await service.getSnapshot();
        if (snapshot.ok) {
          for (const record of [...snapshot.value.records].reverse()) await nativeProcessManager.remove(record.id);
        }
        await nativeProcessManager.stopAppScoped();
      }
      await Promise.all([...children.values()].map(stopChild));
    }
  }, 300_000);

  it("creates a private server and a restricted builder bound to the active local server", async () => {
    const fixture = await createFixture();
    const serverPreflight = await fixture.service.preflight({ kind: "server" });
    expect(serverPreflight).toMatchObject({ ok: true, value: { eligible: true } });

    const serverRequestId = randomUUID();
    const installEvents: ReturnType<typeof fixture.service.getInstallProgress>[] = [];
    const unsubscribe = fixture.service.subscribeInstallProgress(() => {
      installEvents.push(fixture.service.getInstallProgress());
    });
    const installation = fixture.service.create({
      kind: "server", requestId: serverRequestId, expectedRevision: 0,
      name: "Local lab", multiplayerPort: 34567, mode: "app",
    });
    expect(installEvents[0]?.sessions[0]).toMatchObject({ requestId: serverRequestId,
      deploymentId: null, phase: "preparing", percent: 5, status: "running" });
    const installed = await installation;
    expect(installed).toMatchObject({ ok: true, value: { kind: "server", status: "running" } });
    if (!installed.ok) throw new Error(installed.error);
    const serverProgress = fixture.service.getInstallProgress().sessions.find(({ requestId }) => requestId === serverRequestId);
    expect(serverProgress).toMatchObject({ deploymentId: installed.value.id,
      phase: "complete", percent: 100, status: "complete", truncated: false });
    expect(installEvents.some(({ sessions }) => sessions[0]?.phase === "downloading" && sessions[0].percent === 60)).toBe(true);
    expect(installEvents.some(({ sessions }) => sessions[0]?.phase === "profile")).toBe(true);
    expect(installEvents.some(({ sessions }) => sessions[0]?.phase === "connecting")).toBe(true);
    const serverOutput = serverProgress?.chunks.map(({ bytes }) => Buffer.from(bytes).toString("utf8")).join("");
    expect(serverOutput).toContain("Download 50% complete.");
    expect(serverOutput).toContain("Download 100% complete.");
    expect(serverOutput).toContain("Checking the server RPC connection.");
    expect(serverOutput).not.toContain("CLIENT-PRIVATE-KEY");
    unsubscribe();
    expect(fixture.operatorCalls[0]).toMatchObject({
      permission: "all", endpointHost: "127.0.0.1", port: 34567,
    });
    expect(fixture.started[0]).toMatchObject({ role: "server", args: ["daemon", "--lhost", "0.0.0.0", "--lport", "34567"] });
    expect(fixture.started[0]?.environment["SLIVER_ROOT_DIR"]).toContain(installed.value.id);
    const savedConfig = await readFile(join(fixture.root, "configs", `local-server-${installed.value.id}.cfg`));
    fixture.activeConfig = { configName: "Local lab", configBytes: savedConfig };
    fixture.service.setTargetSource(17);

    const builderPreflight = await fixture.service.preflight({ kind: "builder" });
    expect(builderPreflight).toMatchObject({
      ok: true, value: { eligible: true, activeServer: { status: "connected", source: "local" } },
    });
    if (!builderPreflight.ok || !builderPreflight.value.targetToken) throw new Error("missing target token");
    const revision = (await fixture.service.getSnapshot());
    if (!revision.ok) throw new Error(revision.error);
    const builder = await fixture.service.create({
      kind: "builder", requestId: randomUUID(), expectedRevision: revision.value.revision, name: "Builder A",
      targetToken: builderPreflight.value.targetToken, mode: "login",
    });
    expect(builder).toMatchObject({ ok: true, value: { kind: "builder", status: "running", targetName: "Local lab" } });
    expect(fixture.operatorCalls[1]).toMatchObject({ permission: "builder", endpointHost: "127.0.0.1", port: 34567 });
    expect(fixture.started[1]).toMatchObject({ role: "builder", startAtLogin: true });
    expect(fixture.started[1]?.args.slice(0, 3)).toEqual(["builder", "--config", expect.stringContaining("profile.cfg")]);

    const snapshot = await fixture.service.getSnapshot();
    expect(snapshot).toMatchObject({ ok: true, value: { records: [{ kind: "server" }, { kind: "builder" }] } });
    expect(JSON.stringify(snapshot)).not.toContain("CLIENT-PRIVATE-KEY");
    const state = await readFile(join(fixture.root, "deployments", "state.json"), "utf8");
    expect(state).not.toContain("CLIENT-PRIVATE-KEY");
  });

  it("bounds abandoned target bindings and frees their capacity when they expire", async () => {
    let now = 1_000;
    const fixture = await createFixture({ remoteAvailable: true, now: () => now });
    fixture.service.setTargetSource(17);
    fixture.activeConfig = { configName: "Remote", configBytes: profile("original", "remote.example", 31337) };
    const tokens: string[] = [];
    for (let index = 0; index < 64; index += 1) {
      const preflight = await fixture.service.preflight({ kind: "builder" });
      if (!preflight.ok || !preflight.value.targetToken) throw new Error("missing target token");
      tokens.push(preflight.value.targetToken);
    }
    expect(await fixture.service.preflight({ kind: "builder" })).toMatchObject({
      ok: true, value: { eligible: false, reason: "Too many local deployment targets are awaiting confirmation; wait for them to expire" },
    });
    now += 5 * 60 * 1000;
    expect(await fixture.service.preflight({ kind: "builder" })).toMatchObject({
      ok: true, value: { eligible: true, targetToken: expect.any(String) },
    });
    expect(await fixture.service.create({ kind: "builder", requestId: randomUUID(), expectedRevision: 0,
      name: "Expired", targetToken: tokens[0]!, mode: "app" })).toMatchObject({
      ok: false, error: expect.stringContaining("expired"),
    });
    expect(fixture.started).toHaveLength(0);
  });

  it("rejects changed target bindings and requires SSH for unmanaged remote workers", async () => {
    const fixture = await createFixture();
    fixture.service.setTargetSource(17);
    fixture.activeConfig = { configName: "Remote", configBytes: profile("original", "remote.example", 31337) };
    const noSsh = await fixture.service.preflight({ kind: "builder" });
    expect(noSsh).toMatchObject({ ok: true, value: { eligible: false, setupRequired: "ssh" } });

    const remote = await createFixture({ remoteAvailable: true });
    remote.service.setTargetSource(17);
    remote.activeConfig = { configName: "Remote", configBytes: profile("original", "remote.example", 31337) };
    const preflight = await remote.service.preflight({ kind: "builder" });
    if (!preflight.ok || !preflight.value.targetToken) throw new Error("missing target token");
    remote.activeConfig = { configName: "Other", configBytes: profile("other", "other.example", 31337) };
    const create = await remote.service.create({
      kind: "builder", requestId: randomUUID(), expectedRevision: 0, name: "Bound", targetToken: preflight.value.targetToken, mode: "app",
    });
    expect(create).toMatchObject({ ok: false, error: expect.stringContaining("connection changed") });
    expect(remote.started).toHaveLength(0);
  });

  it("rejects a remote restricted profile signed for a different server", async () => {
    const fixture = await createFixture({ remoteAvailable: true, remoteCa: "OTHER-SERVER-CA" });
    fixture.service.setTargetSource(17);
    fixture.activeConfig = { configName: "Remote", configBytes: profile("operator", "remote.example", 31337) };
    const preflight = await fixture.service.preflight({ kind: "crackstation" });
    if (!preflight.ok || !preflight.value.targetToken) throw new Error("missing target token");
    const create = await fixture.service.create({
      kind: "crackstation", requestId: randomUUID(), expectedRevision: 0, name: "Station",
      targetToken: preflight.value.targetToken, mode: "app",
    });
    expect(create).toMatchObject({ ok: false, error: expect.stringContaining("different Sliver server") });
    expect(fixture.started).toHaveLength(0);
  });

  it("removes an unverified operator profile written before validation", async () => {
    const fixture = await createFixture({ invalidServerProfile: true });
    const requestId = randomUUID();
    const result = await fixture.service.create({ kind: "server", requestId, expectedRevision: 0,
      name: "Invalid", multiplayerPort: 34567, mode: "app" });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("failed local verification") });
    const snapshot = await fixture.service.getSnapshot();
    if (!snapshot.ok) throw new Error(snapshot.error);
    expect(snapshot.value.records[0]?.status).toBe("failed");
    const id = snapshot.value.records[0]?.id;
    if (!id) throw new Error("Missing failed deployment");
    const progress = fixture.service.getInstallProgress().sessions.find((session) => session.requestId === requestId);
    expect(progress).toMatchObject({ deploymentId: id, phase: "failed", status: "failed" });
    const output = progress?.chunks.map(({ bytes }) => Buffer.from(bytes).toString("utf8")).join("");
    expect(output).toContain("Local deployment failed.");
    expect(output).not.toContain("CLIENT-PRIVATE-KEY");
    await expect(readFile(join(fixture.root, "deployments", "deployments", id, "profile.cfg"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("detects tampering before restart and refuses to remove a server with local workers", async () => {
    const fixture = await createFixture();
    const server = await fixture.service.create({
      kind: "server", requestId: randomUUID(), expectedRevision: 0, name: "Local", multiplayerPort: 34567, mode: "app",
    });
    if (!server.ok) throw new Error(server.error);
    fixture.activeConfig = { configName: "Local", configBytes: await readFile(join(fixture.root, "configs", `local-server-${server.value.id}.cfg`)) };
    fixture.service.setTargetSource(17);
    const preflight = await fixture.service.preflight({ kind: "builder" });
    if (!preflight.ok || !preflight.value.targetToken) throw new Error("missing target token");
    const builder = await fixture.service.create({
      kind: "builder", requestId: randomUUID(), expectedRevision: 4, name: "Worker", targetToken: preflight.value.targetToken, mode: "app",
    });
    if (!builder.ok) throw new Error(builder.error);
    let snapshot = await fixture.service.getSnapshot();
    if (!snapshot.ok) throw new Error(snapshot.error);
    const removeServer = await fixture.service.remove({ id: server.value.id, expectedRevision: snapshot.value.revision });
    expect(removeServer).toMatchObject({ ok: false, error: expect.stringContaining("Remove local workers") });
    await fixture.service.stop({ id: builder.value.id, expectedRevision: snapshot.value.revision });
    snapshot = await fixture.service.getSnapshot();
    if (!snapshot.ok) throw new Error(snapshot.error);
    const builderExecutable = fixture.started.find(({ id }) => id === builder.value.id)?.executable;
    if (!builderExecutable) throw new Error("Missing staged builder executable");
    await writeFile(builderExecutable, "changed binary");
    const restart = await fixture.service.start({ id: builder.value.id, expectedRevision: snapshot.value.revision });
    expect(restart).toMatchObject({ ok: false, error: expect.stringContaining("changed after installation") });
  });

  it("reconciles process state and drains in-flight work before shutdown", async () => {
    let enterStage!: () => void;
    let releaseStage!: () => void;
    const entered = new Promise<void>((resolve) => { enterStage = resolve; });
    const gate = new Promise<void>((resolve) => { releaseStage = resolve; });
    const fixture = await createFixture({ stageGate: gate, onStage: () => enterStage() });
    const create = fixture.service.create({ kind: "server", requestId: randomUUID(), expectedRevision: 0,
      name: "Shutdown test", multiplayerPort: 34567, mode: "app" });
    await entered;
    const drained = fixture.service.beginShutdown();
    const rejected = fixture.service.create({ kind: "server", requestId: randomUUID(), expectedRevision: 1,
      name: "Rejected", multiplayerPort: 34568, mode: "app" });
    releaseStage();
    expect(await create).toMatchObject({ ok: true, value: { status: "running" } });
    await drained;
    expect(await rejected).toMatchObject({ ok: false, error: expect.stringContaining("shutting down") });

    const ready = await createFixture();
    const server = await ready.service.create({ kind: "server", requestId: randomUUID(), expectedRevision: 0,
      name: "Reconcile", multiplayerPort: 34567, mode: "app" });
    if (!server.ok) throw new Error(server.error);
    ready.running = false;
    await ready.service.reconcileProcessStates();
    const snapshot = await ready.service.getSnapshot();
    expect(snapshot).toMatchObject({ ok: true, value: { records: [{ status: "stopped" }] } });
  });

  it("rejects unsupported Windows deployments without persisting them", async () => {
    const fixture = await createFixture({ platform: "win32" });
    const preflight = await fixture.service.preflight({ kind: "server" });
    expect(preflight).toMatchObject({ ok: true, value: { eligible: false } });
    const create = await fixture.service.create({ kind: "server", requestId: randomUUID(), expectedRevision: 0,
      name: "Windows", multiplayerPort: 34567, mode: "app" });
    expect(create).toMatchObject({ ok: false, error: "Local deployment is not supported on Windows yet" });
    const snapshot = await fixture.service.getSnapshot();
    expect(snapshot).toMatchObject({ ok: true, value: { revision: 0, records: [] } });
  });

  it("keeps only eight recent install sessions and isolates output snapshots", async () => {
    const fixture = await createFixture();
    const ids = Array.from({ length: 9 }, () => randomUUID());
    for (const requestId of ids) {
      const result = await fixture.service.create({ kind: "server", requestId,
        expectedRevision: 1, name: "Stale", multiplayerPort: 34567, mode: "app" });
      expect(result).toMatchObject({ ok: false, error: expect.stringContaining("refresh") });
    }
    const sessions = fixture.service.getInstallProgress().sessions;
    expect(sessions.map(({ requestId }) => requestId)).toEqual(ids.slice(1));
    expect(sessions.every(({ status, deploymentId }) => status === "failed" && deploymentId === null)).toBe(true);
    const firstByte = sessions[0]?.chunks[0]?.bytes[0];
    expect(firstByte).toBeDefined();
    sessions[0]?.chunks[0]?.bytes.fill(0);
    expect(fixture.service.getInstallProgress().sessions[0]?.chunks[0]?.bytes[0]).toBe(firstByte);
    const duplicate = await fixture.service.create({ kind: "server", requestId: ids[8]!,
      expectedRevision: 0, name: "Duplicate", multiplayerPort: 34567, mode: "app" });
    expect(duplicate).toMatchObject({ ok: false, error: expect.stringContaining("already used") });
  });
});

async function createFixture(options: { remoteAvailable?: boolean; remoteCa?: string;
  stageGate?: Promise<void>; onStage?: () => void; platform?: NodeJS.Platform;
  invalidServerProfile?: boolean; now?: () => number } = {}) {
  const root = await mkdtemp(join(tmpdir(), "sliver-local-service-test-"));
  dirs.push(root);
  const started: LocalDeploymentProcessSpec[] = [];
  const operatorCalls: LocalOperatorInput[] = [];
  const fixture = {
    root,
    started,
    operatorCalls,
    activeConfig: null as LocalDeploymentActiveConfig | null,
    running: true,
    service: null as unknown as LocalDeploymentService,
  };
  const catalog: SliverReleaseCatalog = { version: "v1.7.9", assets: [SERVER_ASSET] };
  const crackCatalog: SliverReleaseCatalog = { version: "v0.0.4", assets: [CRACK_ASSET] };
  const stagePrivate = async (target: SliverReleaseTarget, destination: string,
    onProgress: (received: number, total: number) => void) => {
    options.onStage?.();
    await options.stageGate;
    onProgress(10, 20);
    onProgress(20, 20);
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    await writeFile(destination, Buffer.from(`verified ${target.artifact} binary`), { mode: 0o700 });
    await chmod(destination, 0o700);
    return { version: target.artifact === "crackstation" ? "v0.0.4" : "v1.7.9",
      fileName: target.artifact, path: destination, size: 20 };
  };
  fixture.service = await LocalDeploymentService.create({
    rootDirectory: join(root, "deployments"),
    operatorConfigDirectory: join(root, "configs"),
    processManager: {
      async start(spec) { started.push(spec); },
      async stop() {},
      async inspect() { return { running: fixture.running }; },
      async remove() {},
      async stopAppScoped() {},
    },
    releaseDownloader: { latestRelease: async () => catalog, stagePrivate },
    crackstationReleaseDownloader: { latestRelease: async () => crackCatalog, stagePrivate },
    copyActiveConfig: async () => {
      if (!fixture.activeConfig) throw new Error("No active config");
      return { configName: fixture.activeConfig.configName, configBytes: Buffer.from(fixture.activeConfig.configBytes) };
    },
    ...(options.remoteAvailable ? { remoteProfileProvider: {
      async availability() { return true; },
      async create(input: { operatorName: string; targetEndpoint: string; targetPort: number }) {
        return profile(input.operatorName, input.targetEndpoint, input.targetPort, options.remoteCa);
      },
    } } : {}),
    runLocalOperator: async (input) => {
      operatorCalls.push(input);
      const bytes = profile(input.operatorName,
        options.invalidServerProfile && input.permission === "all" ? "invalid.example" : input.endpointHost,
        input.port);
      await mkdir(dirname(input.outputPath), { recursive: true, mode: 0o700 });
      await writeFile(input.outputPath, bytes, { mode: 0o600 });
      return bytes;
    },
    probeServer: async () => undefined,
    probeWorker: async () => undefined,
    idFactory: randomUUID,
    ...(options.now ? { now: options.now } : {}),
    platform: options.platform ?? "darwin",
    arch: "arm64",
  });
  return fixture;
}

function profile(operator: string, lhost: string, lport: number, ca = "MANAGED-SLIVER-CA"): Buffer {
  const config: SliverClientConfig = {
    operator, lhost, lport, ca_certificate: ca,
    certificate: "CLIENT-CERTIFICATE", private_key: "CLIENT-PRIVATE-KEY", token: "token",
  };
  return Buffer.from(JSON.stringify(config));
}

function freeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (!address || typeof address === "string") reject(new Error("No local port"));
        else resolve(address.port);
      });
    });
  });
}

async function stopChild(child: ChildProcess | undefined): Promise<void> {
  if (!child || child.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 5_000);
    child.once("exit", () => { clearTimeout(timeout); resolve(); });
    child.kill("SIGTERM");
  });
}
