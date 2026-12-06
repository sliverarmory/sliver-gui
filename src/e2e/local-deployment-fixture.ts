import { randomUUID } from "node:crypto";

import type { ApplicationLocalDeploymentController } from "../main/application.js";
import type { OperationResult } from "../shared/contracts.js";
import type {
  LocalDeploymentInstallPhase,
  LocalDeploymentInstallProgress,
  LocalDeploymentRecord,
  LocalDeploymentSnapshot,
} from "../shared/local-deployment-contracts.js";

export interface FakeLocalInstallControl {
  advance(): { phase: LocalDeploymentInstallPhase; percent: number };
  complete(): void;
  appendServerLog(line: string): void;
  addWorker(kind: "builder" | "crackstation"): { id: string; name: string };
  appendWorkerLog(id: string, line: string): void;
}

/** Drive the real isolated window and IPC from a controlled main-process install. */
export function createFakeLocalDeploymentFixture(serverConfigPath: string): {
  controller: ApplicationLocalDeploymentController;
  control: FakeLocalInstallControl;
} {
  const deploymentId = randomUUID();
  const changedListeners = new Set<() => void>();
  const progressListeners = new Set<() => void>();
  const now = new Date().toISOString();
  let revision = 0;
  let record: LocalDeploymentRecord | null = null;
  const workers: LocalDeploymentRecord[] = [];
  const workerLogs = new Map<string, string>();
  let progress: LocalDeploymentInstallProgress | null = null;
  let serverLogs = "";
  let resolveCreate: ((result: OperationResult<LocalDeploymentRecord>) => void) | null = null;
  const currentTarget = { status: "none", reason: "Connect to a Sliver server first" } as const;

  const snapshot = (): LocalDeploymentSnapshot => ({
    v: 1,
    revision,
    records: record ? [record, ...workers] : [],
    currentTarget,
  });
  const emitChanged = (): void => { for (const listener of changedListeners) listener(); };
  const emitProgress = (): void => { for (const listener of progressListeners) listener(); };
  const append = (phase: LocalDeploymentInstallPhase, percent: number, line: string): void => {
    if (!progress) throw new Error("Local install has not started");
    const sequence = progress.chunks.length + 1;
    progress = {
      ...progress,
      phase,
      percent,
      status: phase === "complete" ? "complete" : "running",
      chunks: [...progress.chunks, { sequence, bytes: Uint8Array.from(Buffer.from(`${line}\n`, "utf8")) }],
    };
    emitProgress();
  };

  const controller: ApplicationLocalDeploymentController = {
    setTargetSource: () => undefined,
    beginShutdown: async () => undefined,
    reconcileProcessStates: async () => undefined,
    subscribe: (listener) => {
      changedListeners.add(listener);
      return () => { changedListeners.delete(listener); };
    },
    subscribeInstallProgress: (listener) => {
      progressListeners.add(listener);
      return () => { progressListeners.delete(listener); };
    },
    getSnapshot: async () => ({ ok: true, value: snapshot() }),
    getInstallProgress: () => ({ sessions: progress ? [progress] : [] }),
    getLogs: async ({ id }) => {
      if (record?.id === id && record.status === "running") {
        return { ok: true, value: { text: serverLogs, truncated: false } };
      }
      const worker = workers.find((item) => item.id === id && item.status === "running");
      return worker
        ? { ok: true, value: { text: workerLogs.get(id) ?? "", truncated: false } }
        : { ok: false, error: "Deployment logs are unavailable" };
    },
    resolveServerConfigPath: async ({ id }) => record?.id === id && record.kind === "server" && record.status === "running"
      ? { ok: true, value: serverConfigPath }
      : { ok: false, error: "Server config has not been generated yet" },
    preflight: async ({ kind }) => ({ ok: true, value: {
      kind,
      hostOs: process.platform === "linux" ? "linux" : "darwin",
      hostArch: process.arch,
      eligible: kind === "server",
      reason: kind === "server" ? null : "Connect to a Sliver server first",
      activeServer: currentTarget,
    } }),
    create: async (input) => {
      if (input.kind !== "server" || record || input.expectedRevision !== revision) {
        return { ok: false, error: "Invalid E2E local server installation" };
      }
      record = {
        id: deploymentId,
        kind: "server",
        name: input.name,
        mode: input.mode,
        status: "installing",
        version: null,
        targetName: null,
        multiplayerPort: input.multiplayerPort,
        createdAt: now,
        updatedAt: now,
        lastError: null,
      };
      revision += 1;
      emitChanged();
      progress = {
        requestId: input.requestId,
        deploymentId,
        kind: "server",
        phase: "preparing",
        percent: 5,
        status: "running",
        truncated: false,
        chunks: [],
      };
      append("preparing", 5, "Preparing local server installation");
      return new Promise<OperationResult<LocalDeploymentRecord>>((resolve) => { resolveCreate = resolve; });
    },
    start: async () => ({ ok: false, error: "Lifecycle actions are disabled in this E2E fixture" }),
    stop: async () => ({ ok: false, error: "Lifecycle actions are disabled in this E2E fixture" }),
    remove: async () => ({ ok: false, error: "Lifecycle actions are disabled in this E2E fixture" }),
    getRemoteTargetForSshSetup: async () => null,
  };

  const control: FakeLocalInstallControl = {
    advance: () => {
      if (!progress || !resolveCreate) throw new Error("Local install is not pending");
      if (progress.phase === "preparing") append("downloading", 35, "Downloading verified Sliver release");
      else if (progress.phase === "downloading") append("verifying", 60, "Verifying Sliver release signature");
      else throw new Error(`Cannot advance local install from ${progress.phase}`);
      return { phase: progress.phase, percent: progress.percent };
    },
    complete: () => {
      if (!record || !progress || !resolveCreate) throw new Error("Local install is not pending");
      append("starting", 85, "Starting local Sliver server");
      append("connecting", 95, "Checking loopback connection");
      record = { ...record, status: "running", version: "v1.2.3", updatedAt: new Date().toISOString() };
      serverLogs = "Sliver server runtime started\n\u001b[36mINFO\u001b[0m colored server event\n";
      revision += 1;
      emitChanged();
      append("complete", 100, "Local Sliver server is ready");
      const resolve = resolveCreate;
      resolveCreate = null;
      resolve({ ok: true, value: record });
    },
    appendServerLog: (line) => {
      if (!record || record.status !== "running") throw new Error("Local server is not running");
      serverLogs += `${line}\n`;
    },
    addWorker: (kind) => {
      if (!record || record.status !== "running") throw new Error("Local server is not running");
      const id = randomUUID();
      const name = kind === "builder" ? "Local builder" : "Local crackstation";
      workers.push({
        id, kind, name, mode: "app", status: "running", version: "v1.2.3",
        targetName: record.name, multiplayerPort: null, createdAt: now,
        updatedAt: new Date().toISOString(), lastError: null,
      });
      workerLogs.set(id, `${name} runtime started\n`);
      revision += 1;
      emitChanged();
      return { id, name };
    },
    appendWorkerLog: (id, line) => {
      if (!workers.some((item) => item.id === id)) throw new Error("Local worker is unavailable");
      workerLogs.set(id, `${workerLogs.get(id) ?? ""}${line}\n`);
    },
  };

  return { controller, control };
}
