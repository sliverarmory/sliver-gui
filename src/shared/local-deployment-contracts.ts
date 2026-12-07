import type { OperationResult } from "./contracts.js";
import type { ApplicationSettingsState } from "./application-settings-contracts.js";

export const LOCAL_DEPLOYMENT_IPC_INVOKE = {
  getApplicationSettings: "sliver:local-deployment:application-settings:get",
  getInstallProgress: "sliver:local-deployment:install-progress:get",
  getLogs: "sliver:local-deployment:logs:get",
  openServerConfig: "sliver:local-deployment:server-config:open",
  openCloudDeploymentWindow: "sliver:local-deployment:cloud-window:open",
  snapshot: "sliver:local-deployment:snapshot:get",
  preflight: "sliver:local-deployment:preflight",
  chooseSshPrivateKey: "sliver:local-deployment:ssh-key:choose",
  configureRemoteSsh: "sliver:local-deployment:ssh:configure",
  create: "sliver:local-deployment:create",
  start: "sliver:local-deployment:start",
  stop: "sliver:local-deployment:stop",
  remove: "sliver:local-deployment:remove",
} as const;

export const LOCAL_DEPLOYMENT_IPC_EVENTS = {
  changed: "sliver:local-deployment:changed",
  installProgress: "sliver:local-deployment:install-progress",
  applicationSettingsChanged: "sliver:application-settings:changed",
} as const;

export const LOCAL_DEPLOYMENT_STATE_VERSION = 1 as const;

export type LocalDeploymentKind = "server" | "builder" | "crackstation";
export type LocalDeploymentMode = "app" | "login";
export type LocalDeploymentStatus = "installing" | "running" | "stopped" | "failed";
export type LocalDeploymentHostOs = "darwin" | "linux" | "win32" | "other";
export type LocalDeploymentInstallPhase = "preparing" | "downloading" | "verifying" | "profile" |
  "starting" | "connecting" | "complete" | "failed";

export interface LocalDeploymentInstallProgress {
  readonly requestId: string;
  readonly deploymentId: string | null;
  readonly kind: LocalDeploymentKind;
  readonly phase: LocalDeploymentInstallPhase;
  readonly percent: number;
  readonly status: "running" | "complete" | "failed";
  readonly truncated: boolean;
  readonly chunks: readonly { readonly sequence: number; readonly bytes: Uint8Array }[];
}

export interface LocalDeploymentInstallProgressSnapshot {
  readonly sessions: readonly LocalDeploymentInstallProgress[];
}

/** Tail of a managed local deployment's runtime log; no path crosses IPC. */
export interface LocalDeploymentLogsSnapshot {
  readonly text: string;
  readonly truncated: boolean;
}

export interface LocalDeploymentLogsInput {
  readonly id: string;
}

/** Selects a managed server by identity; its config path stays in Electron main. */
export interface LocalServerConfigInput {
  readonly id: string;
}

export type LocalDeploymentTarget =
  | {
      readonly status: "connected";
      readonly name: string;
      readonly endpoint: string;
      readonly source: "local" | "cloud" | "remote";
    }
  | { readonly status: "none" | "unsupported"; readonly reason: string };

/** Public display state. Paths, credentials, and operator profiles stay in main. */
export interface LocalDeploymentRecord {
  readonly id: string;
  readonly kind: LocalDeploymentKind;
  readonly name: string;
  readonly mode: LocalDeploymentMode;
  readonly status: LocalDeploymentStatus;
  readonly version: string | null;
  readonly targetName: string | null;
  readonly multiplayerPort: number | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lastError: string | null;
}

export interface LocalDeploymentSnapshot {
  readonly v: typeof LOCAL_DEPLOYMENT_STATE_VERSION;
  readonly revision: number;
  readonly records: readonly LocalDeploymentRecord[];
  readonly currentTarget: LocalDeploymentTarget;
}

export interface LocalDeploymentPreflightInput {
  readonly kind: LocalDeploymentKind;
}

export interface LocalDeploymentPreflight {
  readonly kind: LocalDeploymentKind;
  readonly hostOs: LocalDeploymentHostOs;
  readonly hostArch: string;
  readonly eligible: boolean;
  readonly reason: string | null;
  readonly setupRequired?: "ssh";
  readonly activeServer: LocalDeploymentTarget;
  /** Opaque, short-lived binding to the verified initiating connection. */
  readonly targetToken?: string;
}

export type CreateLocalDeploymentInput =
  | {
      readonly kind: "server";
      readonly requestId: string;
      readonly expectedRevision: number;
      readonly name: string;
      readonly multiplayerPort: number;
      readonly mode: LocalDeploymentMode;
    }
  | {
      readonly kind: "builder" | "crackstation";
      readonly requestId: string;
      readonly expectedRevision: number;
      readonly name: string;
      readonly targetToken: string;
      readonly mode: LocalDeploymentMode;
    };

export interface LocalDeploymentIdInput {
  readonly id: string;
  readonly expectedRevision: number;
}

export interface LocalRemoteSshKeySelection {
  readonly token: string;
  readonly fileName: string;
}

export interface ConfigureLocalRemoteSshInput {
  readonly sshHost: string;
  readonly sshPort: number;
  readonly sshUser: string;
  readonly hostKeySha256: string;
  /** Opaque main-process capability returned by chooseSshPrivateKey. */
  readonly keyToken: string;
  readonly passphrase: string | null;
  readonly serverExecutable: string;
  readonly serverRoot: string;
}

export interface LocalDeploymentAPI {
  getApplicationSettings(): Promise<ApplicationSettingsState>;
  getInstallProgress(): Promise<OperationResult<LocalDeploymentInstallProgressSnapshot>>;
  getLogs(input: LocalDeploymentLogsInput): Promise<OperationResult<LocalDeploymentLogsSnapshot>>;
  openServerConfig(input: LocalServerConfigInput): Promise<OperationResult>;
  openCloudDeploymentWindow(): Promise<OperationResult>;
  snapshot(): Promise<OperationResult<LocalDeploymentSnapshot>>;
  preflight(input: LocalDeploymentPreflightInput): Promise<OperationResult<LocalDeploymentPreflight>>;
  chooseSshPrivateKey(): Promise<OperationResult<LocalRemoteSshKeySelection>>;
  configureRemoteSsh(input: ConfigureLocalRemoteSshInput): Promise<OperationResult>;
  create(input: CreateLocalDeploymentInput): Promise<OperationResult<LocalDeploymentRecord>>;
  start(input: LocalDeploymentIdInput): Promise<OperationResult<LocalDeploymentRecord>>;
  stop(input: LocalDeploymentIdInput): Promise<OperationResult<LocalDeploymentRecord>>;
  remove(input: LocalDeploymentIdInput): Promise<OperationResult<LocalDeploymentSnapshot>>;
  onChanged(listener: (snapshot: LocalDeploymentSnapshot) => void): () => void;
  onInstallProgress(listener: (snapshot: LocalDeploymentInstallProgressSnapshot) => void): () => void;
  onApplicationSettingsChanged(listener: (state: ApplicationSettingsState) => void): () => void;
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const TOKEN = /^[A-Za-z0-9_-]{24,128}$/u;
const HOST = /^[A-Za-z0-9._:-]{1,253}$/u;
const SSH_USER = /^[A-Za-z_][A-Za-z0-9_.@-]{0,63}$/u;
const HOST_KEY_SHA256 = /^SHA256:[A-Za-z0-9+/]{43}$/u;

export function parseConfigureLocalRemoteSshInput(value: unknown): ConfigureLocalRemoteSshInput {
  const input = exactRecord(value, ["sshHost", "sshPort", "sshUser", "hostKeySha256", "keyToken",
    "passphrase", "serverExecutable", "serverRoot"]);
  if (typeof input["sshHost"] !== "string" || !HOST.test(input["sshHost"]) ||
    typeof input["sshPort"] !== "number" || !Number.isInteger(input["sshPort"]) ||
    input["sshPort"] < 1 || input["sshPort"] > 65535 ||
    typeof input["sshUser"] !== "string" || !SSH_USER.test(input["sshUser"]) ||
    typeof input["hostKeySha256"] !== "string" || !HOST_KEY_SHA256.test(input["hostKeySha256"]) ||
    typeof input["keyToken"] !== "string" || !isLocalDeploymentId(input["keyToken"]) ||
    !(input["passphrase"] === null || typeof input["passphrase"] === "string" &&
      input["passphrase"].length <= 4096 && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(input["passphrase"])) ||
    !isRemoteAbsolutePath(input["serverExecutable"]) || !isRemoteAbsolutePath(input["serverRoot"])) {
    throw new TypeError("Invalid remote SSH configuration");
  }
  return input as unknown as ConfigureLocalRemoteSshInput;
}

export function parseLocalDeploymentPreflightInput(value: unknown): LocalDeploymentPreflightInput {
  const input = exactRecord(value, ["kind"]);
  if (!isKind(input["kind"])) throw new TypeError("Invalid local deployment preflight request");
  return { kind: input["kind"] };
}

export function parseCreateLocalDeploymentInput(value: unknown): CreateLocalDeploymentInput {
  const input = record(value);
  if (!isKind(input["kind"]) || !isRevision(input["expectedRevision"]) ||
    !isLocalDeploymentId(input["requestId"]) ||
    !isName(input["name"]) || !isMode(input["mode"])) {
    throw new TypeError("Invalid local deployment request");
  }
  if (input["kind"] === "server") {
    exactRecord(input, ["kind", "requestId", "expectedRevision", "name", "multiplayerPort", "mode"]);
    if (!isPort(input["multiplayerPort"])) throw new TypeError("Invalid local server port");
    return { kind: "server", requestId: input["requestId"], expectedRevision: input["expectedRevision"], name: input["name"],
      multiplayerPort: input["multiplayerPort"], mode: input["mode"] };
  }
  exactRecord(input, ["kind", "requestId", "expectedRevision", "name", "targetToken", "mode"]);
  if (typeof input["targetToken"] !== "string" || !TOKEN.test(input["targetToken"])) {
    throw new TypeError("Invalid local worker target");
  }
  return { kind: input["kind"], requestId: input["requestId"], expectedRevision: input["expectedRevision"],
    name: input["name"], targetToken: input["targetToken"], mode: input["mode"] };
}

export function parseLocalDeploymentIdInput(value: unknown): LocalDeploymentIdInput {
  const input = exactRecord(value, ["id", "expectedRevision"]);
  if (typeof input["id"] !== "string" || !UUID_V4.test(input["id"]) ||
    !isRevision(input["expectedRevision"])) throw new TypeError("Invalid local deployment identity");
  return { id: input["id"], expectedRevision: input["expectedRevision"] };
}

export function isLocalDeploymentId(value: unknown): value is string {
  return typeof value === "string" && UUID_V4.test(value);
}

export function parseLocalDeploymentLogsInput(value: unknown): LocalDeploymentLogsInput {
  const input = exactRecord(value, ["id"]);
  if (!isLocalDeploymentId(input["id"])) throw new TypeError("Invalid local deployment log request");
  return { id: input["id"] };
}

export function parseLocalServerConfigInput(value: unknown): LocalServerConfigInput {
  const input = exactRecord(value, ["id"]);
  if (!isLocalDeploymentId(input["id"])) throw new TypeError("Invalid local server config request");
  return { id: input["id"] };
}

export function parseLocalDeploymentLogsSnapshot(value: unknown): LocalDeploymentLogsSnapshot {
  const input = exactRecord(value, ["text", "truncated"]);
  if (typeof input["text"] !== "string" || input["text"].length > 128 * 1024 ||
    typeof input["truncated"] !== "boolean") {
    throw new TypeError("Invalid local deployment log snapshot");
  }
  return { text: input["text"], truncated: input["truncated"] };
}

/** Validate the bounded, public install transcript before it crosses preload. */
export function parseLocalDeploymentInstallProgressSnapshot(value: unknown): LocalDeploymentInstallProgressSnapshot {
  const input = exactRecord(value, ["sessions"]);
  if (!Array.isArray(input["sessions"]) || input["sessions"].length > 8) {
    throw new TypeError("Invalid local deployment install progress");
  }
  const sessions = input["sessions"].map((item: unknown): LocalDeploymentInstallProgress => {
    const session = exactRecord(item, ["requestId", "deploymentId", "kind", "phase", "percent", "status", "truncated", "chunks"]);
    if (!isLocalDeploymentId(session["requestId"]) ||
      !(session["deploymentId"] === null || isLocalDeploymentId(session["deploymentId"])) ||
      !isKind(session["kind"]) ||
      !["preparing", "downloading", "verifying", "profile", "starting", "connecting", "complete", "failed"].includes(session["phase"] as string) ||
      typeof session["percent"] !== "number" || !Number.isInteger(session["percent"]) ||
      session["percent"] < 0 || session["percent"] > 100 ||
      !["running", "complete", "failed"].includes(session["status"] as string) ||
      session["phase"] === "complete" && (session["status"] !== "complete" || session["percent"] !== 100) ||
      session["phase"] === "failed" && session["status"] !== "failed" ||
      session["status"] === "running" && ["complete", "failed"].includes(session["phase"] as string) ||
      session["status"] === "complete" && session["phase"] !== "complete" ||
      session["status"] === "failed" && session["phase"] !== "failed" ||
      typeof session["truncated"] !== "boolean" || !Array.isArray(session["chunks"]) ||
      session["chunks"].length > 512) {
      throw new TypeError("Invalid local deployment install progress session");
    }
    let previousSequence = 0;
    let totalBytes = 0;
    const chunks = session["chunks"].map((item: unknown) => {
      const chunk = exactRecord(item, ["sequence", "bytes"]);
      if (typeof chunk["sequence"] !== "number" || !Number.isSafeInteger(chunk["sequence"]) ||
        chunk["sequence"] <= previousSequence || !(chunk["bytes"] instanceof Uint8Array) ||
        chunk["bytes"].byteLength > 16 * 1024) {
        throw new TypeError("Invalid local deployment install output chunk");
      }
      previousSequence = chunk["sequence"];
      totalBytes += chunk["bytes"].byteLength;
      if (totalBytes > 256 * 1024) throw new TypeError("Local deployment install output exceeds limit");
      new TextDecoder("utf-8", { fatal: true }).decode(chunk["bytes"]);
      return { sequence: chunk["sequence"], bytes: Uint8Array.from(chunk["bytes"]) };
    });
    return {
      requestId: session["requestId"], deploymentId: session["deploymentId"], kind: session["kind"],
      phase: session["phase"] as LocalDeploymentInstallPhase, percent: session["percent"],
      status: session["status"] as LocalDeploymentInstallProgress["status"],
      truncated: session["truncated"], chunks,
    };
  });
  if (new Set(sessions.map(({ requestId }) => requestId)).size !== sessions.length) {
    throw new TypeError("Duplicate local deployment install request ID");
  }
  return { sessions };
}

export function parseLocalDeploymentSnapshot(value: unknown): LocalDeploymentSnapshot {
  const input = exactRecord(value, ["v", "revision", "records", "currentTarget"]);
  if (input["v"] !== LOCAL_DEPLOYMENT_STATE_VERSION || !isRevision(input["revision"]) ||
    !Array.isArray(input["records"]) || input["records"].length > 1000) {
    throw new TypeError("Invalid local deployment snapshot");
  }
  const target = parseTarget(input["currentTarget"]);
  const records = input["records"].map((value: unknown) => {
    const record = exactRecord(value, ["id", "kind", "name", "mode", "status", "version", "targetName", "multiplayerPort", "createdAt", "updatedAt", "lastError"]);
    if (!isLocalDeploymentId(record["id"]) || !isKind(record["kind"]) || !isName(record["name"]) ||
      !isMode(record["mode"]) || !["installing", "running", "stopped", "failed"].includes(record["status"] as string) ||
      !(record["version"] === null || isShortText(record["version"], 64)) ||
      !(record["targetName"] === null || isShortText(record["targetName"], 120)) ||
      !(record["multiplayerPort"] === null || isPort(record["multiplayerPort"])) ||
      !isShortText(record["createdAt"], 40) || !isShortText(record["updatedAt"], 40) ||
      !(record["lastError"] === null || isShortText(record["lastError"], 500))) {
      throw new TypeError("Invalid local deployment snapshot record");
    }
    return record as unknown as LocalDeploymentRecord;
  });
  if (new Set(records.map(({ id }) => id)).size !== records.length) throw new TypeError("Duplicate local deployment snapshot ID");
  return { v: LOCAL_DEPLOYMENT_STATE_VERSION, revision: input["revision"], records, currentTarget: target };
}

function isKind(value: unknown): value is LocalDeploymentKind {
  return value === "server" || value === "builder" || value === "crackstation";
}

function isMode(value: unknown): value is LocalDeploymentMode {
  return value === "app" || value === "login";
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isPort(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1024 && value <= 65535;
}

function isName(value: unknown): value is string {
  return typeof value === "string" && value.trim() === value && value.length >= 1 &&
    value.length <= 120 && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value);
}

function isShortText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length >= 1 && value.length <= limit &&
    !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value);
}

function isRemoteAbsolutePath(value: unknown): value is string {
  return typeof value === "string" && value.length >= 2 && value.length <= 1024 &&
    /^\/[A-Za-z0-9._+/-]+$/u.test(value) &&
    value.split("/").slice(1).every((part) => part !== "" && part !== "." && part !== "..");
}

function parseTarget(value: unknown): LocalDeploymentTarget {
  const target = record(value);
  if (target["status"] === "connected") {
    exactRecord(target, ["status", "name", "endpoint", "source"]);
    if (!isShortText(target["name"], 120) || !isShortText(target["endpoint"], 260) ||
      !["local", "cloud", "remote"].includes(target["source"] as string)) {
      throw new TypeError("Invalid local deployment target");
    }
    return target as unknown as LocalDeploymentTarget;
  }
  exactRecord(target, ["status", "reason"]);
  if ((target["status"] !== "none" && target["status"] !== "unsupported") ||
    !isShortText(target["reason"], 500)) throw new TypeError("Invalid local deployment target");
  return target as unknown as LocalDeploymentTarget;
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("Invalid local deployment request");
  }
  return value as Record<string, unknown>;
}

function exactRecord(value: unknown, keys: readonly string[]): Record<string, unknown> {
  const input = record(value);
  if (Object.keys(input).length !== keys.length || keys.some((key) => !Object.hasOwn(input, key))) {
    throw new TypeError("Invalid local deployment request");
  }
  return input;
}
