import { CRACK_OPTION_DEFINITIONS, type CrackOptionDefinition, type CrackOptionName } from "./crack-options.js";

export { CRACK_OPTION_DEFINITIONS } from "./crack-options.js";
export type { CrackOptionDefinition, CrackOptionName } from "./crack-options.js";

export const CRACK_LIMITS = Object.freeze({
  credentialIds: 1_000,
  options: 155,
  optionString: 64 * 1024,
  arrayItems: 1_000,
  collectionCharacters: 256,
  stationCharacters: 256,
  fileNameCharacters: 64,
  maxQueryText: 64 * 1024,
  optionPayloadBytes: 4 * 1024 * 1024,
} as const);

export type CrackFileKind = "wordlist" | "rules" | "hcstat2";
export type CrackDataKind = "jobs" | "credentials" | "stations" | "files";
export type CrackJobAction = "cancel" | "pause" | "resume" | "remove";
export type CrackOptionValue = boolean | number | string | string[] | number[];

export interface CrackCredentialSelection {
  credentialIds: string[];
  credentialCollection?: string;
  hashType: number;
  includeCracked?: boolean;
}

export interface CrackCredentialPreview {
  requestedIds: number;
  matchedCredentials: number;
  eligibleCredentials: number;
  excludedNoHash: number;
  excludedAlreadyCracked: number;
  mismatchedHashType: number;
  missingIds: string[];
}

/** Every key is a reviewed CLI option from the pinned Sliver manifest. */
export interface CrackRunInput extends CrackCredentialSelection {
  crackstation?: string;
  options: Partial<Record<CrackOptionName, CrackOptionValue>>;
}

export type CrackJobStatus = "in-progress" | "completed" | "failed" | "cancelled" | "paused" | "unknown";

export interface CrackJobSummary {
  id: string;
  status: CrackJobStatus;
  createdAt: string;
  updatedAt: string;
  completedAt: string;
  resultCount: string;
  keyspace: string;
  error: string;
}

export interface CrackTaskSummary {
  id: string;
  hostUuid: string;
  state: string;
  kind: string;
  attempt: number;
  createdAt: string;
  startedAt: string;
  completedAt: string;
  progressCurrent: string;
  progressTotal: string;
  speed: string;
  temperatureC: number | null;
  estimatedStop: string;
  error: string;
  hasOutput: boolean;
}

export interface CrackResultSummary {
  id: string;
  credentialId: string;
  /** Non-reversible display handle for raw-hash results with no credential ID. */
  hashFingerprint: string;
  taskId: string;
  createdAt: string;
  hasPlaintext: boolean;
}

export interface CrackJobDetail extends CrackJobSummary {
  tasks: CrackTaskSummary[];
  results: CrackResultSummary[];
  hasCommand: boolean;
}

export interface CrackQuerySummary {
  mode: string;
  crackstationHostUuid: string;
  crackstationName: string;
  hashcatVersion: string;
  value: string;
  stderr: string;
}

export interface CrackExecutionResult {
  job?: CrackJobSummary;
  keyspace: string;
  query?: CrackQuerySummary;
}

export interface CrackTopDevice {
  id: string;
  speed: string;
  speedAvailable: boolean;
  temperature: number;
  temperatureAvailable: boolean;
  utilization: number;
  utilizationAvailable: boolean;
}

export interface CrackTopTask {
  id: string;
  hostUuid: string;
  state: string;
  progressCurrent: string;
  progressTotal: string;
  progressExact: boolean;
  devices: CrackTopDevice[];
}

export interface CrackTopJob {
  id: string;
  status: CrackJobStatus;
  createdAt: string;
  updatedAt: string;
  completedAt: string;
  resultCount: string;
  attackMode: number;
  hashType: number;
  hashMode?: number;
  tasks: CrackTopTask[];
}

export interface CrackTopStation {
  id: string;
  name: string;
  hostUuid: string;
  state: string;
  currentCrackJobId: string;
  isSyncing: boolean;
  statusAvailable: boolean;
}

export interface CrackTopSnapshot {
  observedAt: string;
  jobs: CrackTopJob[];
  stations: CrackTopStation[];
}

export interface CrackStationSummary {
  id: string;
  name: string;
  hostUuid: string;
  operatorName: string;
  os: string;
  arch: string;
  hashcatVersion: string;
  state: string;
  currentCrackJobId: string;
  isSyncing: boolean;
  benchmarks: Record<string, string>;
  devices: CrackBackendDeviceSummary[];
}

export interface CrackBackendDeviceSummary {
  backend: "CUDA" | "HIP" | "Metal" | "OpenCL";
  name: string;
  type: string;
  vendor: string;
  backendDeviceId: number;
  memoryFree: string;
  memoryTotal: string;
  clock: number;
  processors: number;
  details: Record<string, string>;
}

export interface CrackBenchmarkSummary {
  name: string;
  hostUuid: string;
  hashcatVersion: string;
  benchmarkHashcatVersion: string;
  benchmarkedAt: string;
  online: boolean;
  fresh: boolean;
  benchmarks: Record<string, string>;
}

export interface CrackFileSummary {
  id: string;
  kind: CrackFileKind;
  name: string;
  sizeBytes: string;
  sha256: string;
  createdAt: string;
  lastModified: string;
}

export interface CrackFileCatalog {
  items: CrackFileSummary[];
  currentDiskUsage: string;
  maxDiskUsage: string;
}

export interface CrackFileAddInput { kind: CrackFileKind; name?: string; }
export interface CrackFileRemoveInput { kind: CrackFileKind; id: string; }
export interface CrackFileAddResult { selected: boolean; file?: CrackFileSummary; }
export interface CrackKeyboardMappingSelection { token: string; name: string; }
export interface CrackFileUploadProgress {
  kind: CrackFileKind;
  fileName: string;
  sentBytes: number;
  totalBytes: number;
  state: "uploading" | "complete" | "failed" | "unknown";
}
export interface CrackJobControlInput { id: string; action: CrackJobAction; }
export interface CrackTimeoutInput { timeoutSeconds?: number; }
export interface CrackResultRevealInput { jobId: string; resultId: string; }
export interface CrackResultReveal { resultId: string; plaintext: Uint8Array; }
export interface CrackResultClipboardResult { expiresAt: string; }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const OPTION_BY_NAME = new Map<string, (typeof CRACK_OPTION_DEFINITIONS)[number]>(CRACK_OPTION_DEFINITIONS.map((item) => [item.name, item]));

export function parseCrackCredentialSelection(value: unknown): CrackCredentialSelection {
  const record = object(value, "crack credential selection");
  exactKeys(record, ["credentialIds", "hashType"], ["credentialCollection", "includeCracked"]);
  if (!Array.isArray(record["credentialIds"]) || record["credentialIds"].length > CRACK_LIMITS.credentialIds) {
    throw new TypeError("Invalid crack credential IDs");
  }
  const credentialIds = record["credentialIds"].map((id) => uuid(id, "credential ID"));
  if (new Set(credentialIds).size !== credentialIds.length) throw new TypeError("Duplicate crack credential IDs");
  return {
    credentialIds,
    hashType: integer(record["hashType"], "hash type", 0, 1_000_000),
    ...(record["credentialCollection"] !== undefined ? { credentialCollection: boundedString(record["credentialCollection"], "credential collection", CRACK_LIMITS.collectionCharacters) } : {}),
    ...(record["includeCracked"] !== undefined ? { includeCracked: optionalBoolean(record["includeCracked"], "include cracked")! } : {}),
  };
}

export function parseCrackRunInput(value: unknown): CrackRunInput {
  const record = object(value, "crack run");
  exactKeys(record, ["credentialIds", "hashType", "options"], ["credentialCollection", "includeCracked", "crackstation"]);
  const selection = parseCrackCredentialSelection({
    credentialIds: record["credentialIds"],
    hashType: record["hashType"],
    credentialCollection: record["credentialCollection"],
    includeCracked: record["includeCracked"],
  });
  const optionsRecord = object(record["options"], "crack options");
  if (Object.keys(optionsRecord).length > CRACK_LIMITS.options) throw new TypeError("Too many crack options");
  const options: Partial<Record<CrackOptionName, CrackOptionValue>> = {};
  let optionPayloadBytes = 0;
  for (const [name, raw] of Object.entries(optionsRecord)) {
    const definition = OPTION_BY_NAME.get(name);
    if (!definition) throw new TypeError(`Unsupported crack option: ${name}`);
    const parsed = parseCrackOptionValue(definition.type, raw, name);
    optionPayloadBytes += new TextEncoder().encode(JSON.stringify(parsed)).length;
    if (optionPayloadBytes > CRACK_LIMITS.optionPayloadBytes) throw new TypeError("Crack options exceed the control-channel budget");
    options[name as CrackOptionName] = parsed;
  }
  return {
    ...selection,
    ...(record["crackstation"] !== undefined ? { crackstation: boundedString(record["crackstation"], "crackstation", CRACK_LIMITS.stationCharacters) } : {}),
    options,
  };
}

export function parseCrackJobId(value: unknown): string { return uuid(value, "crack job ID"); }
export function parseCrackTimeoutInput(value: unknown): CrackTimeoutInput {
  const record = object(value, "crack timeout");
  exactKeys(record, [], ["timeoutSeconds"]);
  return record["timeoutSeconds"] === undefined ? {} : {
    timeoutSeconds: integer(record["timeoutSeconds"], "crack timeout", 1, 86_400),
  };
}
export function parseCrackFileKind(value: unknown): CrackFileKind {
  if (value !== "wordlist" && value !== "rules" && value !== "hcstat2") throw new TypeError("Invalid crack file kind");
  return value;
}
export function parseCrackJobControlInput(value: unknown): CrackJobControlInput {
  const record = object(value, "crack job action");
  exactKeys(record, ["id", "action"]);
  if (record["action"] !== "pause" && record["action"] !== "resume" && record["action"] !== "cancel" && record["action"] !== "remove") {
    throw new TypeError("Invalid crack job action");
  }
  return { id: parseCrackJobId(record["id"]), action: record["action"] };
}
export function parseCrackBenchmarksInput(value: unknown): { all?: boolean } {
  const record = object(value, "crack benchmarks request");
  exactKeys(record, [], ["all"]);
  return record["all"] === undefined ? {} : { all: optionalBoolean(record["all"], "all benchmarks")! };
}
export function parseCrackFileAddInput(value: unknown): CrackFileAddInput {
  const record = object(value, "crack file add");
  exactKeys(record, ["kind"], ["name"]);
  return {
    kind: parseCrackFileKind(record["kind"]),
    ...(record["name"] !== undefined ? { name: boundedString(record["name"], "file name", CRACK_LIMITS.fileNameCharacters) } : {}),
  };
}
export function parseCrackFileRemoveInput(value: unknown): CrackFileRemoveInput {
  const record = object(value, "crack file remove");
  exactKeys(record, ["kind", "id"]);
  return { kind: parseCrackFileKind(record["kind"]), id: uuid(record["id"], "crack file ID") };
}
export function parseCrackResultRevealInput(value: unknown): CrackResultRevealInput {
  const record = object(value, "crack result reveal");
  exactKeys(record, ["jobId", "resultId"]);
  return { jobId: parseCrackJobId(record["jobId"]), resultId: uuid(record["resultId"], "crack result ID") };
}

export function crackFileUri(file: CrackFileSummary): string {
  if (!/^[0-9a-f]{64}$/u.test(file.sha256)) throw new TypeError("Invalid crack file digest");
  return `crackfile://${parseCrackFileKind(file.kind)}/${file.sha256}`;
}

function parseCrackOptionValue(type: CrackOptionDefinition["type"], value: unknown, name: string): CrackOptionValue {
  if (type === "bool") {
    if (typeof value !== "boolean") throw new TypeError(`Invalid ${name} option`);
    return value;
  }
  if (type === "string") return boundedString(value, name, CRACK_LIMITS.optionString);
  if (type === "stringArray" || type === "stringSlice") {
    if (!Array.isArray(value) || value.length > CRACK_LIMITS.arrayItems) throw new TypeError(`Invalid ${name} option`);
    return value.map((item) => boundedString(item, name, CRACK_LIMITS.optionString));
  }
  if (type === "uintSlice") {
    if (!Array.isArray(value) || value.length > CRACK_LIMITS.arrayItems) throw new TypeError(`Invalid ${name} option`);
    return value.map((item) => integer(item, name, 0, 0xffff_ffff));
  }
  if (type === "int64" || type === "uint64") {
    if (typeof value !== "string" || !/^(?:0|[1-9][0-9]{0,19})$/u.test(value)) throw new TypeError(`Invalid ${name} option`);
    const number = BigInt(value);
    if (number > (type === "int64" ? 0x7fff_ffff_ffff_ffffn : 0xffff_ffff_ffff_ffffn)) throw new TypeError(`Invalid ${name} option`);
    return value;
  }
  return integer(value, name, type === "int32" ? -0x8000_0000 : 0, type === "int32" ? 0x7fff_ffff : 0xffff_ffff);
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError(`Invalid ${label}`);
  }
  return value as Record<string, unknown>;
}
function exactKeys(value: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): void {
  const keys = Object.keys(value);
  if (required.some((key) => !keys.includes(key)) || keys.some((key) => !required.includes(key) && !optional.includes(key))) throw new TypeError("Unknown or missing crack request fields");
}
function uuid(value: unknown, label: string): string {
  if (typeof value !== "string" || !UUID.test(value)) throw new TypeError(`Invalid ${label}`);
  return value.toLowerCase();
}
function boundedString(value: unknown, label: string, max: number): string {
  if (typeof value !== "string" || value.length > max || value.includes("\0")) throw new TypeError(`Invalid ${label}`);
  return value;
}
function optionalBoolean(value: unknown, label: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new TypeError(`Invalid ${label}`);
  return value;
}
function integer(value: unknown, label: string, minimum: number, maximum: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > maximum) throw new TypeError(`Invalid ${label}`);
  return value;
}
