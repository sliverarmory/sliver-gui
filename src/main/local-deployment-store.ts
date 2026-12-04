import { chmod, lstat, mkdir } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

import type { LocalDeploymentRecord } from "../shared/local-deployment-contracts.js";
import { isLocalDeploymentId, LOCAL_DEPLOYMENT_STATE_VERSION } from "../shared/local-deployment-contracts.js";
import { readBoundedRegularFile, writePrivateFileAtomic } from "./secure-file.js";

const STATE_FILE = "state.json";
const MAX_STATE_BYTES = 2 * 1024 * 1024;
const DIGEST = /^[0-9a-f]{64}$/u;

/** Paths are derived from the ID; no path supplied by a renderer is persisted. */
export interface StoredLocalDeploymentRecord extends LocalDeploymentRecord {
  readonly binarySha256: string | null;
  readonly profileSha256: string | null;
  readonly targetDigest: string | null;
  readonly targetEndpoint: string | null;
  readonly targetSource: "local" | "cloud" | "remote" | null;
  readonly serverId: string | null;
  readonly savedConfigFileName: string | null;
}

export interface StoredLocalDeploymentState {
  readonly v: typeof LOCAL_DEPLOYMENT_STATE_VERSION;
  readonly revision: number;
  readonly records: readonly StoredLocalDeploymentRecord[];
}

export class LocalDeploymentStore {
  readonly rootDirectory: string;
  readonly filePath: string;
  #state: StoredLocalDeploymentState;
  #mutationChain: Promise<void> = Promise.resolve();

  private constructor(rootDirectory: string, state: StoredLocalDeploymentState) {
    this.rootDirectory = rootDirectory;
    this.filePath = join(rootDirectory, STATE_FILE);
    this.#state = state;
  }

  static async load(rootDirectory: string): Promise<LocalDeploymentStore> {
    if (!isAbsolute(rootDirectory)) throw new TypeError("Local deployment root must be absolute");
    await mkdir(rootDirectory, { recursive: true, mode: 0o700 });
    const root = await lstat(rootDirectory);
    if (root.isSymbolicLink() || !root.isDirectory()) throw new Error("Local deployment root must be a directory");
    if (process.platform !== "win32") await chmod(rootDirectory, 0o700);
    let state: StoredLocalDeploymentState = { v: LOCAL_DEPLOYMENT_STATE_VERSION, revision: 0, records: [] };
    try {
      const loaded = await readBoundedRegularFile(join(rootDirectory, STATE_FILE), {
        label: "Local deployment state", maxBytes: MAX_STATE_BYTES, requirePrivateMode: true,
      });
      try {
        state = parseStoredLocalDeploymentState(JSON.parse(loaded.data.toString("utf8")) as unknown);
      } finally {
        loaded.data.fill(0);
      }
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
    return new LocalDeploymentStore(rootDirectory, state);
  }

  getState(): StoredLocalDeploymentState {
    return this.#state;
  }

  create(record: StoredLocalDeploymentRecord, expectedRevision: number): Promise<StoredLocalDeploymentState> {
    return this.#mutate(async () => {
      this.#requireRevision(expectedRevision);
      if (this.#state.records.some(({ id }) => id === record.id)) throw new Error("Local deployment already exists");
      return this.#commit([...this.#state.records, parseStoredLocalDeploymentRecord(record)]);
    });
  }

  replace(record: StoredLocalDeploymentRecord, expectedRevision: number): Promise<StoredLocalDeploymentState> {
    return this.#mutate(async () => {
      this.#requireRevision(expectedRevision);
      const index = this.#state.records.findIndex(({ id }) => id === record.id);
      if (index < 0) throw new Error("Local deployment no longer exists");
      const current = this.#state.records[index]!;
      if (current.kind !== record.kind || current.createdAt !== record.createdAt) {
        throw new Error("Local deployment identity changed");
      }
      const records = [...this.#state.records];
      records[index] = parseStoredLocalDeploymentRecord(record);
      return this.#commit(records);
    });
  }

  remove(id: string, expectedRevision: number): Promise<StoredLocalDeploymentState> {
    return this.#mutate(async () => {
      this.#requireRevision(expectedRevision);
      if (!this.#state.records.some((record) => record.id === id)) throw new Error("Local deployment no longer exists");
      if (this.#state.records.some((record) => record.serverId === id)) {
        throw new Error("Remove local workers before removing their server");
      }
      return this.#commit(this.#state.records.filter((record) => record.id !== id));
    });
  }

  async #commit(records: readonly StoredLocalDeploymentRecord[]): Promise<StoredLocalDeploymentState> {
    const next = parseStoredLocalDeploymentState({
      v: LOCAL_DEPLOYMENT_STATE_VERSION,
      revision: this.#state.revision + 1,
      records,
    });
    const data = Buffer.from(JSON.stringify(next), "utf8");
    try {
      if (data.length > MAX_STATE_BYTES) throw new Error("Local deployment state is too large");
      await writePrivateFileAtomic(this.filePath, data);
      this.#state = next;
      return next;
    } finally {
      data.fill(0);
    }
  }

  #requireRevision(expectedRevision: number): void {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== this.#state.revision) {
      throw new Error("Local deployments changed; refresh and try again");
    }
    if (this.#state.revision === Number.MAX_SAFE_INTEGER) throw new Error("Local deployment revision is exhausted");
  }

  #mutate<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.#mutationChain.then(operation);
    this.#mutationChain = result.then(() => undefined, () => undefined);
    return result;
  }
}

export function parseStoredLocalDeploymentState(value: unknown): StoredLocalDeploymentState {
  const input = exactRecord(value, ["v", "revision", "records"]);
  if (input["v"] !== LOCAL_DEPLOYMENT_STATE_VERSION ||
    typeof input["revision"] !== "number" || !Number.isSafeInteger(input["revision"]) || input["revision"] < 0 ||
    !Array.isArray(input["records"]) || input["records"].length > 1000) {
    throw new TypeError("Invalid local deployment state");
  }
  const records = input["records"].map(parseStoredLocalDeploymentRecord);
  if (new Set(records.map(({ id }) => id)).size !== records.length) throw new TypeError("Duplicate local deployment ID");
  for (const record of records) {
    if (record.serverId && !records.some(({ id, kind }) => id === record.serverId && kind === "server")) {
      throw new TypeError("Local worker has an unknown managed server");
    }
  }
  return Object.freeze({ v: LOCAL_DEPLOYMENT_STATE_VERSION, revision: input["revision"], records: Object.freeze(records) });
}

export function parseStoredLocalDeploymentRecord(value: unknown): StoredLocalDeploymentRecord {
  const input = exactRecord(value, ["id", "kind", "name", "mode", "status", "version", "targetName", "multiplayerPort", "createdAt", "updatedAt", "lastError", "binarySha256", "profileSha256", "targetDigest", "targetEndpoint", "targetSource", "serverId", "savedConfigFileName"]);
  if (!isLocalDeploymentId(input["id"]) ||
    (input["kind"] !== "server" && input["kind"] !== "builder" && input["kind"] !== "crackstation") ||
    (input["mode"] !== "app" && input["mode"] !== "login") ||
    !["installing", "running", "stopped", "failed"].includes(input["status"] as string) ||
    !plain(input["name"], 120) || !nullablePlain(input["version"], 64) ||
    !nullablePlain(input["targetName"], 120) ||
    !(input["multiplayerPort"] === null || port(input["multiplayerPort"])) ||
    !timestamp(input["createdAt"]) || !timestamp(input["updatedAt"]) ||
    !nullablePlain(input["lastError"], 500) ||
    !nullableDigest(input["binarySha256"]) || !nullableDigest(input["profileSha256"]) ||
    !nullableDigest(input["targetDigest"]) || !nullablePlain(input["targetEndpoint"], 260) ||
    !(input["targetSource"] === null || input["targetSource"] === "local" || input["targetSource"] === "cloud" || input["targetSource"] === "remote") ||
    !(input["serverId"] === null || isLocalDeploymentId(input["serverId"])) ||
    !(input["savedConfigFileName"] === null || input["savedConfigFileName"] === `local-server-${input["id"]}.cfg`)) {
    throw new TypeError("Invalid local deployment record");
  }
  if (input["kind"] === "server" && (input["targetName"] !== null || input["targetSource"] !== null ||
    input["serverId"] !== null || input["targetDigest"] !== null || input["targetEndpoint"] !== null ||
    !port(input["multiplayerPort"]))) throw new TypeError("Invalid local server record");
  if (input["kind"] !== "server" && (input["savedConfigFileName"] !== null || input["multiplayerPort"] !== null)) {
    throw new TypeError("Invalid local worker record");
  }
  return Object.freeze(input as unknown as StoredLocalDeploymentRecord);
}

function exactRecord(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new TypeError("Invalid local deployment state");
  const input = value as Record<string, unknown>;
  if (Object.keys(input).length !== keys.length || keys.some((key) => !Object.hasOwn(input, key))) {
    throw new TypeError("Invalid local deployment state");
  }
  return input;
}

function plain(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length >= 1 && value.length <= limit && value.trim() === value &&
    !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value);
}

function nullablePlain(value: unknown, limit: number): boolean {
  return value === null || plain(value, limit);
}

function nullableDigest(value: unknown): boolean {
  return value === null || (typeof value === "string" && DIGEST.test(value));
}

function port(value: unknown): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= 1024 && value <= 65535;
}

function timestamp(value: unknown): boolean {
  return typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(value) &&
    !Number.isNaN(Date.parse(value));
}

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
