import { clientpb } from "sliver-script";
import { createHash } from "node:crypto";
import {
  CRACK_LIMITS,
  type CrackBenchmarkSummary,
  type CrackCredentialPreview,
  type CrackCredentialSelection,
  type CrackExecutionResult,
  type CrackFileCatalog,
  type CrackFileKind,
  type CrackFileSummary,
  type CrackJobAction,
  type CrackJobDetail,
  type CrackJobSummary,
  type CrackQuerySummary,
  type CrackResultReveal,
  type CrackResultRevealInput,
  type CrackRunInput,
  type CrackStationSummary,
  type CrackTopSnapshot,
} from "../shared/crack-contracts.js";
import { buildCrackCommand, clearCrackCommandSecrets } from "./crack-command.js";
import { crackMutationError } from "./crack-errors.js";
import type { SliverClientAdapter } from "./sliver-client-adapter.js";

const REPRESENTATIVE_MODES = new Set([0, 100, 1000, 1400, 3200, 22000]);
const QUERY_MODES: Readonly<Partial<Record<import("./crack-command.js").BuiltCrackCommand["mode"], clientpb.CrackQueryMode>>> = {
  keyspace: clientpb.CrackQueryMode.CRACK_QUERY_KEYSPACE,
  "total-candidates": clientpb.CrackQueryMode.CRACK_QUERY_TOTAL_CANDIDATES,
  lookup: clientpb.CrackQueryMode.CRACK_QUERY_LOOKUP,
  identify: clientpb.CrackQueryMode.CRACK_QUERY_IDENTIFY,
  "hash-info": clientpb.CrackQueryMode.CRACK_QUERY_HASH_INFO,
};
const MAX_UINT64 = "18446744073709551615";
const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export async function previewCrackCredentials(client: SliverClientAdapter, input: CrackCredentialSelection): Promise<CrackCredentialPreview> {
  const credentials = await client.credentialsAll();
  try { return projectCredentialPreview(credentials, input); }
  finally { credentials.forEach(clearCredential); }
}

export function projectCredentialPreview(credentials: readonly clientpb.Credential[], input: CrackCredentialSelection): CrackCredentialPreview {
  const byId = new Map(credentials.map((credential) => [credential.ID.toLowerCase(), credential]));
  const selected = new Map<string, clientpb.Credential>();
  const missingIds: string[] = [];
  for (const id of input.credentialIds) {
    const credential = byId.get(id.toLowerCase());
    if (!credential) missingIds.push(id);
    else selected.set(credential.ID.toLowerCase(), credential);
  }
  if (input.credentialCollection) {
    for (const credential of credentials) {
      if (credential.Collection === input.credentialCollection) selected.set(credential.ID.toLowerCase(), credential);
    }
  }
  let eligibleCredentials = 0;
  let excludedNoHash = 0;
  let excludedAlreadyCracked = 0;
  let mismatchedHashType = 0;
  for (const credential of selected.values()) {
    if (!credential.Hash) { excludedNoHash++; continue; }
    if (credential.IsCracked && !input.includeCracked) { excludedAlreadyCracked++; continue; }
    if (credential.HashType !== input.hashType) { mismatchedHashType++; continue; }
    eligibleCredentials++;
  }
  return {
    requestedIds: input.credentialIds.length,
    matchedCredentials: selected.size,
    eligibleCredentials,
    excludedNoHash,
    excludedAlreadyCracked,
    mismatchedHashType,
    missingIds,
  };
}

export async function executeCrack(client: SliverClientAdapter, input: CrackRunInput, keyboardMapping?: Buffer): Promise<CrackExecutionResult> {
  const built = buildCrackCommand(input, keyboardMapping);
  try {
    if (built.mode === "dashboard") throw new Error("Open the Crack dashboard to view jobs and stations");
    if (built.mode === "job" && (input.credentialIds.length > 0 || input.credentialCollection)) {
      const preview = await previewCrackCredentials(client, { credentialIds: input.credentialIds, hashType: built.command.HashMode ?? input.hashType,
        ...(input.credentialCollection ? { credentialCollection: input.credentialCollection } : {}),
        ...(input.includeCracked ? { includeCracked: true } : {}) });
      if (preview.missingIds.length) throw new Error("Selected credentials changed; refresh the inventory and review the run");
      if (preview.mismatchedHashType) throw new Error("Selected credentials contain a different hash type");
      if (preview.eligibleCredentials === 0 && built.command.Hashes.length === 0) {
        throw new Error("No eligible hashes remain in the selected credentials");
      }
    }
    if (built.mode === "job" && input.credentialIds.length === 0 && !input.credentialCollection && built.command.Hashes.length === 0) {
      throw new Error("A crack job needs a selected credential or an explicit hash");
    }
    if (built.backendInfoOnly) {
      const stations = await listCrackStations(client);
      const level = built.command.BackendInfoLevel;
      const value = stations.map((station) => {
        const devices = station.devices.map((device) => level > 1 ? device : { backend: device.backend, name: device.name,
          memoryFree: device.memoryFree, memoryTotal: device.memoryTotal, clock: device.clock, processors: device.processors });
        return { name: station.name, hostUuid: station.hostUuid, hashcatVersion: station.hashcatVersion, devices };
      });
      return { keyspace: "", query: { mode: "backend-info", crackstationHostUuid: "", crackstationName: "",
        hashcatVersion: "", value: JSON.stringify(value), stderr: "" } };
    }
    const method = requireCrackMethod(client.crack, "Crack");
    let response: clientpb.CrackResponse;
    try { response = await method(built.command, built.timeoutSeconds); }
    catch (error) {
      if (built.mode === "job") throw crackMutationError("Crack submission", error, "refresh jobs");
      throw error;
    }
    try {
      if (built.mode === "job" && !response.Job) {
        throw crackMutationError("Crack submission", new Error("Server returned no crack job"), "refresh jobs");
      }
      if (built.mode !== "job") return projectSynchronousCrackResponse(response, built.mode, input.crackstation?.trim() ?? "");
      return {
        keyspace: response.Keyspace,
        ...(response.Job ? { job: projectCrackJob(response.Job) } : {}),
      };
    } finally { if (response.Job) clearCrackJobSecrets(response.Job); }
  } finally { clearCrackCommandSecrets(built.command); }
}

export async function listCrackJobs(client: SliverClientAdapter, timeoutSeconds?: number): Promise<CrackJobSummary[]> {
  const response = await requireCrackMethod(client.crackJobs, "CrackJobs")(timeoutSeconds);
  try { return response.Jobs.slice(0, 100).map(projectCrackJob); }
  finally { response.Jobs.forEach(clearCrackJobSecrets); }
}

export async function getCrackJob(client: SliverClientAdapter, id: string, timeoutSeconds?: number): Promise<CrackJobDetail> {
  const job = await requireCrackMethod(client.crackJobById, "CrackJobByID")(id, timeoutSeconds);
  try {
    if (job.ID.toLowerCase() !== id.toLowerCase()) throw new Error("Crack job changed while loading");
    return {
      ...projectCrackJob(job),
      hasCommand: Boolean(job.Command),
      tasks: job.Tasks.slice(0, 1000).map((task) => ({
        ...projectTaskStatus(task.LatestStatusJSON),
        id: task.ID,
        hostUuid: task.HostUUID,
        state: clientpb.crackTaskStateToJSON(task.State).toLowerCase().replace(/^crack_task_/u, ""),
        kind: clientpb.crackTaskKindToJSON(task.Kind).toLowerCase().replace(/^crack_task_/u, ""),
        attempt: task.Attempt,
        createdAt: date(task.CreatedAt),
        startedAt: date(task.StartedAt),
        completedAt: date(task.CompletedAt),
        error: boundedCrackError(task.Err, job),
        hasOutput: task.Stdout.length > 0 || task.Stderr.length > 0,
      })),
      results: job.Results.slice(0, 10_000).map((result) => ({
        id: result.ID,
        credentialId: result.CredentialID,
        hashFingerprint: createHash("sha256").update(result.Hash).digest("hex").slice(0, 12),
        taskId: result.CrackTaskID,
        createdAt: date(result.CreatedAt),
        hasPlaintext: true,
      })),
    };
  } finally { clearCrackJobSecrets(job); }
}

export async function revealCrackResult(client: SliverClientAdapter, input: CrackResultRevealInput): Promise<CrackResultReveal> {
  const job = await requireCrackMethod(client.crackJobById, "CrackJobByID")(input.jobId);
  try {
    if (job.ID.toLowerCase() !== input.jobId.toLowerCase()) throw new Error("Crack job changed while loading");
    const result = job.Results.find((entry) => entry.ID.toLowerCase() === input.resultId.toLowerCase());
    if (!result) throw new Error("Crack result is unavailable");
    if (result.Plaintext.length > 64 * 1024) throw new Error("Crack result exceeds the reveal limit");
    return { resultId: result.ID, plaintext: Uint8Array.from(result.Plaintext) };
  } finally { clearCrackJobSecrets(job); }
}

export async function controlCrackJob(client: SliverClientAdapter, action: CrackJobAction, id: string): Promise<CrackJobSummary | undefined> {
  let result: clientpb.CrackJob | undefined;
  try { result = await requireCrackMethod(client.crackJobControl, "CrackJobControl")(action, id); }
  catch (error) { throw crackMutationError("Crack job action", error, "refresh the job"); }
  if (!result) return undefined;
  try { return projectCrackJob(result); }
  finally { clearCrackJobSecrets(result); }
}

export async function getCrackTop(client: SliverClientAdapter): Promise<CrackTopSnapshot> {
  const response = await requireCrackMethod(client.crackTop, "CrackTop")();
  return {
    observedAt: date(response.ObservedAt),
    jobs: response.Jobs.slice(0, 500).map((job) => ({
      id: job.ID, status: jobStatus(job.Status), createdAt: date(job.CreatedAt), updatedAt: date(job.UpdatedAt),
      completedAt: date(job.CompletedAt), resultCount: job.ResultCount, attackMode: job.AttackMode,
      hashType: job.HashType, ...(job.HashMode !== undefined ? { hashMode: job.HashMode } : {}),
      tasks: job.Tasks.slice(0, 1000).map((task) => ({
        id: task.ID, hostUuid: task.HostUUID,
        state: clientpb.crackTaskStateToJSON(task.State).toLowerCase().replace(/^crack_task_/u, ""),
        progressCurrent: task.ProgressCurrent, progressTotal: task.ProgressTotal, progressExact: task.ProgressExact,
        devices: task.Devices.map((device) => ({
          id: device.ID, speed: device.Speed, speedAvailable: device.SpeedAvailable,
          temperature: device.Temperature, temperatureAvailable: device.TemperatureAvailable,
          utilization: device.Utilization, utilizationAvailable: device.UtilizationAvailable,
        })),
      })),
    })),
    stations: response.Crackstations.map((station) => ({
      id: station.ID, name: station.Name, hostUuid: station.HostUUID,
      state: clientpb.statesToJSON(station.State).toLowerCase(), currentCrackJobId: station.CurrentCrackJobID,
      isSyncing: station.IsSyncing, statusAvailable: station.StatusAvailable,
    })),
  };
}

export async function listCrackStations(client: SliverClientAdapter): Promise<CrackStationSummary[]> {
  const method = client.getCrackstations;
  if (!method) throw new Error("The connected Sliver client does not support Crackstations");
  const response = await method();
  return response.Crackstations.map((station) => ({
    id: station.ID, name: station.Name, hostUuid: station.HostUUID, operatorName: station.OperatorName,
    os: station.GOOS, arch: station.GOARCH, hashcatVersion: station.HashcatVersion,
    state: station.Status ? clientpb.statesToJSON(station.Status.State).toLowerCase() : "unknown",
    currentCrackJobId: station.Status?.CurrentCrackJobID ?? "", isSyncing: station.Status?.IsSyncing ?? false,
    benchmarks: stringMap(station.Benchmarks),
    devices: [
      ...station.CUDA.map((device) => projectDevice("CUDA", device)),
      ...station.HIP.map((device) => projectDevice("HIP", device)),
      ...station.Metal.map((device) => projectDevice("Metal", device)),
      ...station.OpenCL.map((device) => projectDevice("OpenCL", device)),
    ],
  }));
}

export async function listCrackBenchmarks(client: SliverClientAdapter, all: boolean): Promise<CrackBenchmarkSummary[]> {
  const response = await requireCrackMethod(client.crackstationBenchmarks, "CrackstationBenchmarks")();
  return response.Snapshots.map((snapshot) => {
    let rates = Object.entries(snapshot.Benchmarks);
    if (!all) {
      const representative = rates.filter(([mode]) => REPRESENTATIVE_MODES.has(Number(mode)));
      rates = representative.length ? representative : rates.slice(0, 6);
    }
    return {
      name: snapshot.Name, hostUuid: snapshot.HostUUID, hashcatVersion: snapshot.CurrentHashcatVersion,
      benchmarkHashcatVersion: snapshot.BenchmarkHashcatVersion, benchmarkedAt: date(snapshot.BenchmarkedAt),
      online: snapshot.Online, fresh: snapshot.Fresh, benchmarks: Object.fromEntries(rates),
    };
  });
}

export async function listCrackFiles(client: SliverClientAdapter, kind: CrackFileKind): Promise<CrackFileCatalog> {
  const response = await requireCrackMethod(client.crackFilesList, "CrackFilesList")(fileType(kind));
  return {
    items: response.Files.map(projectCrackFile).filter((file) => file.kind === kind),
    currentDiskUsage: response.CurrentDiskUsage,
    maxDiskUsage: response.MaxDiskUsage,
  };
}

export function projectCrackFile(file: clientpb.CrackFile): CrackFileSummary {
  return { id: file.ID, kind: fileKind(file.Type), name: file.Name, sizeBytes: file.UncompressedSize,
    sha256: file.Sha2256.toLowerCase(), createdAt: date(file.CreatedAt), lastModified: date(file.LastModified) };
}

export function fileType(kind: CrackFileKind): clientpb.CrackFileType {
  if (kind === "wordlist") return clientpb.CrackFileType.WORDLIST;
  if (kind === "rules") return clientpb.CrackFileType.RULES;
  return clientpb.CrackFileType.MARKOV_HCSTAT2;
}

function fileKind(type: clientpb.CrackFileType): CrackFileKind {
  if (type === clientpb.CrackFileType.WORDLIST) return "wordlist";
  if (type === clientpb.CrackFileType.RULES) return "rules";
  if (type === clientpb.CrackFileType.MARKOV_HCSTAT2) return "hcstat2";
  throw new Error("Unsupported crack file type");
}

function projectCrackJob(job: clientpb.CrackJob): CrackJobSummary {
  return { id: job.ID, status: jobStatus(job.Status), createdAt: date(job.CreatedAt), updatedAt: date(job.UpdatedAt),
    completedAt: date(job.CompletedAt), resultCount: job.ResultCount, keyspace: job.Keyspace,
    error: boundedCrackError(job.Err, job) };
}

function projectSynchronousCrackResponse(
  response: clientpb.CrackResponse,
  mode: import("./crack-command.js").BuiltCrackCommand["mode"],
  selector: string,
): CrackExecutionResult {
  const expectedMode = QUERY_MODES[mode];
  if (expectedMode === undefined) throw new Error("Invalid synchronous crack query mode");
  if (response.Job) throw new Error(`Server returned an unexpected job for ${mode} query`);
  const query = response.Query;
  if (!query) {
    // Older servers returned only Keyspace. A selected station needs typed
    // metadata so that the operator can verify the exact worker used.
    if (mode !== "keyspace" || selector) throw new Error(`Server returned an empty ${mode} query result`);
    const value = canonicalCrackDecimal(response.Keyspace, mode);
    return { keyspace: value, query: { mode, crackstationHostUuid: "", crackstationName: "",
      hashcatVersion: "", value, stderr: "" } };
  }
  if (query.Mode !== expectedMode) throw new Error(`Server returned a mismatched ${mode} query mode`);
  if (selector) {
    const matches = CANONICAL_UUID.test(selector)
      ? query.CrackstationHostUUID.toLowerCase() === selector.toLowerCase()
      : query.CrackstationName === selector;
    if (!matches) throw new Error(`Server returned a result from a different crackstation for ${mode} query`);
  }
  const value = mode === "keyspace" || mode === "total-candidates"
    ? canonicalCrackDecimal(query.Value, mode)
    : query.Value;
  if (!value.trim()) throw new Error(`Server returned an empty ${mode} query result`);
  const projected = projectCrackQuery(query, mode, value);
  return { keyspace: mode === "keyspace" ? value : "", query: projected };
}

function canonicalCrackDecimal(value: string, mode: string): string {
  const raw = value.trim();
  if (!/^[0-9]+$/u.test(raw)) throw new Error(`Server returned invalid ${mode} result`);
  const canonical = raw.replace(/^0+/u, "") || "0";
  if (canonical.length > MAX_UINT64.length ||
    (canonical.length === MAX_UINT64.length && canonical > MAX_UINT64)) {
    throw new Error(`Server returned invalid ${mode} result`);
  }
  return canonical;
}

function projectCrackQuery(query: clientpb.CrackQueryResult, mode: string, value: string): CrackQuerySummary {
  return { mode, crackstationHostUuid: query.CrackstationHostUUID,
    crackstationName: query.CrackstationName, hashcatVersion: query.HashcatVersion,
    value: boundedQueryText(value), stderr: boundedQueryText(query.Stderr) };
}

function projectDevice(backend: "CUDA" | "HIP" | "Metal" | "OpenCL", value: object): CrackStationSummary["devices"][number] {
  const device = value as Record<string, unknown>;
  const details: Record<string, string> = {};
  for (const [key, field] of Object.entries(device)) {
    if (["Type", "Vendor", "Name", "BackendDeviceID", "MemoryFree", "MemoryTotal", "Clock", "Processors"].includes(key)) continue;
    if (typeof field === "string" || typeof field === "number" || typeof field === "boolean") details[key] = String(field).slice(0, 256);
  }
  return {
    backend,
    name: String(device["Name"] ?? ""), type: String(device["Type"] ?? ""), vendor: String(device["Vendor"] ?? ""),
    backendDeviceId: Number(device["BackendDeviceID"] ?? 0),
    memoryFree: String(device["MemoryFree"] ?? ""), memoryTotal: String(device["MemoryTotal"] ?? ""),
    clock: Number(device["Clock"] ?? 0), processors: Number(device["Processors"] ?? 0), details,
  };
}

function jobStatus(status: clientpb.CrackJobStatus): CrackJobSummary["status"] {
  if (status === clientpb.CrackJobStatus.IN_PROGRESS) return "in-progress";
  if (status === clientpb.CrackJobStatus.COMPLETED) return "completed";
  if (status === clientpb.CrackJobStatus.FAILED) return "failed";
  if (status === clientpb.CrackJobStatus.CANCELLED) return "cancelled";
  if (status === clientpb.CrackJobStatus.PAUSED) return "paused";
  return "unknown";
}
function date(value: string): string {
  if (!value || value === "0") return "";
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : "";
}
function boundedQueryText(value: string): string {
  return value.slice(0, CRACK_LIMITS.maxQueryText).replace(/\u001b\[[0-9;]*[A-Za-z]/gu, "");
}
function boundedCrackError(raw: string, job: clientpb.CrackJob): string {
  if (!raw) return "";
  let value = raw.slice(0, 4096)
    .replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/gu, "")
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/gu, "")
    .replace(/[\u0000-\u001f\u007f-\u009f]/gu, " ")
    .replace(/\s+/gu, " ").trim();
  const secrets = new Set<string>();
  const add = (secret: string | undefined): void => { if (secret) secrets.add(secret); };
  const addBytes = (bytes: Uint8Array | undefined): void => {
    if (!bytes?.length || bytes.length > 4096) return;
    try { add(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
    catch { /* Binary material has no exact text representation to redact. */ }
    if (bytes.length <= 512) add(Buffer.from(bytes).toString("hex"));
  };
  const addCommand = (command: clientpb.CrackCommand | undefined): void => {
    if (!command) return;
    command.Hashes.forEach(add);
    add(command.BrainPassword);
    add(command.BrainPasswordV7);
    addBytes(command.Stdin);
  };
  addCommand(job.Command);
  job.Tasks.forEach((task) => addCommand(task.Command));
  job.Results.forEach((result) => { add(result.Hash); addBytes(result.Plaintext); });
  for (const secret of [...secrets].sort((left, right) => right.length - left.length)) {
    value = value.replaceAll(secret, "[redacted]");
  }
  const encoded = new TextEncoder().encode(value);
  if (encoded.length <= 512) return value;
  return new TextDecoder().decode(encoded.subarray(0, 509)).replace(/\uFFFD$/u, "") + "...";
}
function stringMap(value: Record<number, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, item]));
}
function projectTaskStatus(raw: Uint8Array): Pick<import("../shared/crack-contracts.js").CrackTaskSummary,
  "progressCurrent" | "progressTotal" | "speed" | "temperatureC" | "estimatedStop"> {
  const empty = { progressCurrent: "", progressTotal: "", speed: "", temperatureC: null, estimatedStop: "" };
  if (!raw.length || raw.length > 1024 * 1024) return empty;
  try {
    const lines = new TextDecoder().decode(raw).trim().split(/\r?\n/u);
    let parsed: Record<string, unknown> | undefined;
    for (let index = lines.length - 1; index >= 0; index--) {
      try {
        const candidate: unknown = JSON.parse(lines[index]!);
        if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
          parsed = candidate as Record<string, unknown>;
          break;
        }
      } catch { /* Hashcat can append diagnostics after a status line. */ }
    }
    if (!parsed) return empty;
    const progress = Array.isArray(parsed["progress"]) ? parsed["progress"] : [];
    const devices = Array.isArray(parsed["devices"]) ? parsed["devices"] : [];
    let speed = 0n;
    let temperatureC: number | null = null;
    for (const item of devices.slice(0, 64)) {
      if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
      const device = item as Record<string, unknown>;
      const rawSpeed = device["speed"];
      if ((typeof rawSpeed === "string" || typeof rawSpeed === "number") && /^[0-9]{1,24}$/u.test(String(rawSpeed))) {
        speed += BigInt(String(rawSpeed));
      }
      const rawTemp = device["temp"] ?? device["temperature"];
      if (rawTemp !== undefined && rawTemp !== null) {
        const temp = Number(rawTemp);
        if (Number.isFinite(temp) && temp >= 0 && temp <= 200 && (temperatureC === null || temp > temperatureC)) temperatureC = temp;
      }
    }
    const numeric = (value: unknown): string => (typeof value === "string" || typeof value === "number") && /^[0-9]+$/u.test(String(value))
      ? String(value).slice(0, 24) : "";
    return {
      progressCurrent: numeric(progress[0]), progressTotal: numeric(progress[1]),
      speed: speed > 0n ? speed.toString() : "", temperatureC,
      estimatedStop: numeric(parsed["estimated_stop"]),
    };
  } catch { return empty; }
}
function clearCredential(credential: clientpb.Credential): void {
  credential.Plaintext = "";
  credential.Hash = "";
}
function clearCrackJobSecrets(job: clientpb.CrackJob): void {
  if (job.Command) clearCrackCommandSecrets(job.Command);
  for (const task of job.Tasks) {
    task.Stdout.fill(0); task.Stderr.fill(0); task.LatestStatusJSON.fill(0); task.RecoveredJSON.fill(0);
    if (task.Command) clearCrackCommandSecrets(task.Command);
  }
  for (const result of job.Results) { result.Plaintext.fill(0); result.Hash = ""; }
}
function requireCrackMethod<T extends (...args: never[]) => Promise<unknown>>(method: T | undefined, label: string): T {
  if (!method) throw new Error(`The connected Sliver client does not support ${label}`);
  return method;
}
