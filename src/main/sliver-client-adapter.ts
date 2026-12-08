import {
  SliverClient,
  timeoutSecondsToNanoseconds,
  withTimeoutSignal,
  type SliverClientConfig,
  type SessionRegistryWriteValue,
  sliverpb,
  type clientpb,
} from "sliver-script";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { SessionRegistryHive } from "../shared/session-contracts.js";

/**
 * The complete, reviewed main-process Sliver surface.
 *
 * Keeping this as an explicit Pick is a security boundary: target operations
 * cannot obtain the raw RPC client or select a method from renderer data.
 */
export type SliverClientMethod =
  | "connect"
  | "disconnect"
  | "getVersion"
  | "jobs"
  | "startPortForward"
  | "listPortForwards"
  | "stopPortForward"
  | "startSocks5Proxy"
  | "listSocks5Proxies"
  | "stopSocks5Proxy"
  | "startReversePortForward"
  | "listReversePortForwards"
  | "stopReversePortForward"
  | "implantBuilds"
  | "implantProfiles"
  | "getCompiler"
  | "startMTLSListener"
  | "startWGListener"
  | "startDNSListener"
  | "startHTTPListenerWithOptions"
  | "startHTTPSListenerWithOptions"
  | "startTCPStagerListenerWithOptions"
  | "killJob"
  | "generateUniqueIP"
  | "generateImplant"
  | "regenerateImplant"
  | "deleteImplantBuild"
  | "stageImplantBuild"
  | "saveImplantProfile"
  | "deleteImplantProfile"
  | "lootAll"
  | "websites"
  | "website"
  | "websiteRemove"
  | "websiteAddContent"
  | "websiteUpdateContent"
  | "websiteRemoveContent"
  | "lootAdd"
  | "lootUpdate"
  | "lootRemove"
  | "lootContent"
  | "credentialsAll"
  | "credentialById"
  | "credentialAdd"
  | "credentialRemove"
  | "credentialSniffHashType"
  | "getOperators"
  | "getSessions"
  | "getBeacons"
  | "renameSession"
  | "renameBeacon"
  | "pingSession"
  | "pingBeacon"
  | "getEnvSession"
  | "getEnvBeacon"
  | "setEnvSession"
  | "setEnvBeacon"
  | "unsetEnvSession"
  | "unsetEnvBeacon"
  | "killSession"
  | "killBeacon"
  | "reconfigureBeacon"
  | "openSessionFromBeacon"
  | "closeSession"
  | "getBeaconTasks"
  | "fetchBeaconTask"
  | "cancelBeaconTask"
  | "rmBeacon"
  | "currentTokenOwnerSession"
  | "listEnvSession"
  | "revealEnvSession"
  | "ifconfigSession"
  | "netstatSession"
  | "pwdSession"
  | "cdSession"
  | "lsSession"
  | "downloadFileSession"
  | "uploadSession"
  | "grepSession"
  | "cpSession"
  | "mvSession"
  | "mkdirSession"
  | "rmSession"
  | "mountsSession"
  | "memfilesListSession"
  | "memfilesAddSession"
  | "memfilesRmSession"
  | "chmodSession"
  | "chownSession"
  | "chtimesSession"
  | "psSession"
  | "terminateSessionProcess"
  | "processDumpSession"
  | "screenshotSession"
  | "servicesSession"
  | "serviceDetailSession"
  | "startServiceSession"
  | "stopServiceSession"
  | "registryReadSession"
  | "registryListSubkeysSession"
  | "registryListValuesSession"
  | "registryReadHiveSession"
  | "registryWriteSession"
  | "registryCreateKeySession"
  | "registryDeleteKeySession"
  | "startShellSession"
  | "executeSession"
  | "executeBeacon"
  | "executeChildrenSession"
  | "executeChildrenBeacon"
  | "executeAssemblySession"
  | "executeAssemblyBeacon"
  | "executeShellcodeSession"
  | "executeShellcodeBeacon"
  | "sideloadSession"
  | "sideloadBeacon"
  | "spawnDllSession"
  | "spawnDllBeacon"
  | "getShellcodeEncoderMap"
  | "migrateSession"
  | "migrateBeacon"
  | "msfSession"
  | "msfBeacon"
  | "msfRemoteSession"
  | "msfRemoteBeacon"
  | "runSshSession"
  | "runAsSession"
  | "runAsBeacon"
  | "makeTokenSession"
  | "makeTokenBeacon"
  | "impersonateSession"
  | "impersonateBeacon"
  | "revToSelfSession"
  | "revToSelfBeacon"
  | "getSystemSession"
  | "getPrivsSession"
  | "getPrivsBeacon"
  | "currentTokenOwnerBeacon"
  | "backdoorSession"
  | "hijackDllSession"
  | "startRemoteServiceSession"
  | "removeRemoteServiceSession";

export type SliverClientAdapter = Pick<
  SliverClient,
  Exclude<SliverClientMethod, "connect"> | "event$" | "eventStreamState$"
> & {
  connect(): Promise<unknown>;
  /** Whether the SDK can register and retrieve bounded native extensions on its artifact channel. */
  readonly nativeExtensionArtifactTransportAvailable: boolean;
  /** Server inventory only; does not query or operate an individual target. */
  getPivotGraph?(): Promise<clientpb.PivotGraph>;
  getExternalBuilders?(): Promise<clientpb.Builders>;
  getCrackstations?(): Promise<clientpb.Crackstations>;
  crack?(command: clientpb.CrackCommand, timeoutSeconds: number): Promise<clientpb.CrackResponse>;
  crackJobs?(timeoutSeconds?: number): Promise<clientpb.CrackJobs>;
  crackJobById?(id: string, timeoutSeconds?: number): Promise<clientpb.CrackJob>;
  crackJobControl?(action: "cancel" | "pause" | "resume" | "remove", id: string): Promise<clientpb.CrackJob | undefined>;
  crackTop?(): Promise<clientpb.CrackTopSnapshot>;
  crackstationBenchmarks?(): Promise<clientpb.CrackBenchmarkSnapshots>;
  crackFilesList?(type: clientpb.CrackFileType): Promise<clientpb.CrackFiles>;
  crackFileCreate?(file: clientpb.CrackFile): Promise<clientpb.CrackFile>;
  crackFileChunkUpload?(chunk: clientpb.CrackFileChunk): Promise<void>;
  crackFileComplete?(file: clientpb.CrackFile): Promise<void>;
  crackFileDelete?(file: clientpb.CrackFile): Promise<void>;
  pwdBeacon(beaconId: string, timeoutSeconds: number): Promise<sliverpb.Pwd>;
  lsBeacon(beaconId: string, path: string, timeoutSeconds: number): Promise<sliverpb.Ls>;
  psBeacon(beaconId: string, fullInfo: boolean, timeoutSeconds: number): Promise<sliverpb.Ps>;
  ifconfigBeacon(beaconId: string, timeoutSeconds: number): Promise<sliverpb.Ifconfig>;
  envBeacon(beaconId: string, name: string, timeoutSeconds: number): Promise<sliverpb.EnvInfo>;
  whoamiBeacon(beaconId: string, timeoutSeconds: number): Promise<sliverpb.CurrentTokenOwner>;
  netstatBeacon(beaconId: string, options: BeaconNetstatOptions, timeoutSeconds: number): Promise<sliverpb.Netstat>;
  mountBeacon(beaconId: string, timeoutSeconds: number): Promise<sliverpb.Mount>;
  memfilesBeacon(beaconId: string, timeoutSeconds: number): Promise<sliverpb.Ls>;
  catBeacon(beaconId: string, path: string, timeoutSeconds: number): Promise<sliverpb.Download>;
  /** Queues one explicitly selected, bounded PowerShell AD collector file. */
  uploadAdCollectionBeacon(beaconId: string, path: string, script: Buffer, timeoutSeconds: number): Promise<sliverpb.Upload>;
  /** Queues removal of only a generated AD collection path, never a beacon. */
  rmAdCollectionBeacon(beaconId: string, path: string, timeoutSeconds: number): Promise<sliverpb.Rm>;
  /** Queue one bounded AD collection file download; response is an async task acknowledgement. */
  downloadAdCollectionBeacon(beaconId: string, path: string, maxBytes: number, timeoutSeconds: number): Promise<sliverpb.Download>;
  /** Fetch one capped AD collection DownloadReq task through the public control RPC. */
  fetchAdCollectionBeaconTask(taskId: string, timeoutSeconds: number): Promise<clientpb.BeaconTask>;
  headBeacon(beaconId: string, path: string, options: BeaconTextSliceOptions, timeoutSeconds: number): Promise<sliverpb.Download>;
  tailBeacon(beaconId: string, path: string, options: BeaconTextSliceOptions, timeoutSeconds: number): Promise<sliverpb.Download>;
  grepBeacon(beaconId: string, options: BeaconGrepOptions, timeoutSeconds: number): Promise<sliverpb.Grep>;
  registryReadBeacon(beaconId: string, options: BeaconRegistryKeyOptions, timeoutSeconds: number): Promise<sliverpb.RegistryRead>;
  registryListSubkeysBeacon(beaconId: string, options: BeaconRegistryLocationOptions, timeoutSeconds: number): Promise<sliverpb.RegistrySubKeyList>;
  registryListValuesBeacon(beaconId: string, options: BeaconRegistryLocationOptions, timeoutSeconds: number): Promise<sliverpb.RegistryValuesList>;
  registryWriteBeacon(beaconId: string, options: BeaconRegistryWriteOptions, timeoutSeconds: number): Promise<sliverpb.RegistryWrite>;
  registryCreateBeacon(beaconId: string, options: BeaconRegistryKeyOptions, timeoutSeconds: number): Promise<sliverpb.RegistryCreateKey>;
  registryDeleteBeacon(beaconId: string, options: BeaconRegistryKeyOptions, timeoutSeconds: number): Promise<sliverpb.RegistryDeleteKey>;
  servicesBeacon(beaconId: string, options: BeaconServicesOptions, timeoutSeconds: number): Promise<sliverpb.Services>;
  serviceDetailBeacon(beaconId: string, options: BeaconServiceNameOptions, timeoutSeconds: number): Promise<sliverpb.ServiceDetail>;
  serviceStartBeacon(beaconId: string, options: BeaconServiceNameOptions, timeoutSeconds: number): Promise<sliverpb.ServiceInfo>;
  serviceStopBeacon(beaconId: string, options: BeaconServiceNameOptions, timeoutSeconds: number): Promise<sliverpb.ServiceInfo>;
  /** Executes one main-selected Armory object through the fixed BOF RPC. */
  callBofSession(sessionId: string, object: Buffer, argumentsBuffer: Buffer, entrypoint: string, timeoutSeconds: number): Promise<sliverpb.CallExtension>;
  callBofBeacon(beaconId: string, object: Buffer, argumentsBuffer: Buffer, entrypoint: string, timeoutSeconds: number): Promise<sliverpb.CallExtension>;
  /** Fetches one exact, bounded server-saved beacon task on the control channel. */
  fetchBeaconTaskContent(beaconId: string, taskId: string, description: string, timeoutSeconds?: number): Promise<clientpb.BeaconTask>;
  /** Fetches only a correlated BOF task on the SDK's 16 MiB control channel. */
  fetchBofBeaconTask(beaconId: string, taskId: string, description: BofTaskDescription, timeoutSeconds?: number): Promise<clientpb.BeaconTask>;
  /** Registers a main-selected installed COFF loader for a legacy BOF. */
  registerBofLoaderSession(sessionId: string, loader: Buffer, init: string, os: string, timeoutSeconds: number): Promise<sliverpb.RegisterExtension>;
  registerBofLoaderBeacon(beaconId: string, loader: Buffer, init: string, os: string, timeoutSeconds: number): Promise<sliverpb.RegisterExtension>;
  /** Calls only that registered loader with a main-packed BOF envelope. */
  callLegacyBofSession(sessionId: string, loader: Buffer, argumentsBuffer: Buffer, exportName: string, timeoutSeconds: number): Promise<sliverpb.CallExtension>;
  callLegacyBofBeacon(beaconId: string, loader: Buffer, argumentsBuffer: Buffer, exportName: string, timeoutSeconds: number): Promise<sliverpb.CallExtension>;
  /** Registers the fixed Windows RustHound DLL from main-owned Armory bytes. */
  registerAdCollectorSession(sessionId: string, extension: Buffer, timeoutSeconds: number): Promise<sliverpb.RegisterExtension>;
  registerAdCollectorBeacon(beaconId: string, extension: Buffer, timeoutSeconds: number): Promise<sliverpb.RegisterExtension>;
  /** Calls one fixed RustHound export; args and callback output are framed JSON. */
  callAdCollectorSession(sessionId: string, extensionName: string, args: Buffer, timeoutSeconds: number): Promise<sliverpb.CallExtension>;
  callAdCollectorBeacon(beaconId: string, extensionName: string, args: Buffer, timeoutSeconds: number): Promise<sliverpb.CallExtension>;
  /** Fetches one exact extension task, including the large registration request. */
  fetchAdCollectorBeaconTask(beaconId: string, taskId: string, kind: "register" | "call", extensionName: string, timeoutSeconds: number): Promise<clientpb.BeaconTask>;
};

export type SliverClientFactory = (config: SliverClientConfig) => SliverClientAdapter;

export interface BeaconNetstatOptions {
  tcp: boolean;
  udp: boolean;
  ip4: boolean;
  ip6: boolean;
  listen: boolean;
}

export interface BeaconTextSliceOptions {
  bytes?: number;
  lines?: number;
}

export interface BeaconGrepOptions {
  path: string;
  pattern: string;
  recursive: boolean;
  before: number;
  after: number;
}

export interface BeaconRegistryLocationOptions {
  hive: SessionRegistryHive;
  path: string;
  hostname?: string;
}

export interface BeaconRegistryKeyOptions extends BeaconRegistryLocationOptions {
  key: string;
}

/** Binary values are main-owned bytes; never send them through renderer IPC. */
export interface BeaconRegistryWriteOptions extends BeaconRegistryKeyOptions {
  value: SessionRegistryWriteValue;
}

export interface BeaconServicesOptions {
  hostname?: string;
}

export interface BeaconServiceNameOptions extends BeaconServicesOptions {
  name: string;
}

/** One byte past the maximum accepted complete text result detects truncation. */
export const BEACON_TEXT_READ_PROBE_BYTES = 64 * 1024 + 1;
export const BEACON_TEXT_READ_MAX_BYTES = BEACON_TEXT_READ_PROBE_BYTES - 1;
export const BEACON_TEXT_READ_MAX_LINES = 4_096;

export type BofTaskDescription = "CallExtensionReq" | "RegisterExtensionReq";
export const BEACON_TASK_CONTENT_REQUEST_MAX_BYTES = 14 * 1024 * 1024;
export const BEACON_TASK_CONTENT_MAX_BYTES = 15 * 1024 * 1024;
export const BEACON_TASK_CONTENT_RESPONSE_MAX_BYTES = BEACON_TASK_CONTENT_MAX_BYTES;
export const BOF_TASK_REQUEST_MAX_BYTES = BEACON_TASK_CONTENT_REQUEST_MAX_BYTES;
export const BOF_TASK_RESPONSE_MAX_BYTES = 4 * 1024 * 1024;
export const BOF_TASK_CONTENT_MAX_BYTES = BEACON_TASK_CONTENT_MAX_BYTES;
const AD_EXTENSION_MAX_BYTES = 32 * 1024 * 1024;
const AD_EXTENSION_ARGS_MAX_BYTES = 16 * 1024;
const AD_EXTENSION_TASK_RESPONSE_MAX_BYTES = 128 * 1024;
const AD_EXTENSION_EXPORT = "RustHoundCE";
const TASK_ID = /^[A-Za-z0-9_-]{1,128}$/u;
const TASK_DESCRIPTION = /^[A-Za-z][A-Za-z0-9_]{0,255}$/u;
const AD_COLLECTION_REMOTE_PATH = /^C:\\Users\\Public\\(?:sliver-ad-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.ps1|\d{14}_sliver-ad-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.zip)$/iu;
const REGISTRY_VALUE_MAX_BYTES = 4 * 1024 * 1024;
const REGISTRY_HIVES = new Set<SessionRegistryHive>(["HKCU", "HKLM", "HKCR", "HKU", "HKCC"]);

function beaconTaskRequest(beaconId: string, timeoutSeconds: number) {
  return {
    Async: true,
    Timeout: timeoutSecondsToNanoseconds(timeoutSeconds),
    BeaconID: beaconId,
    SessionID: "",
  };
}

function checkedPath(path: string): string {
  if (typeof path !== "string" || path.length === 0 || path.length > 4_096 || path.includes("\0")) {
    throw new Error("Invalid beacon file path");
  }
  return path;
}

function checkedAdCollectionPath(path: string, scriptOnly = false): string {
  if (typeof path !== "string" || !AD_COLLECTION_REMOTE_PATH.test(path) ||
      (scriptOnly && !path.toLowerCase().endsWith(".ps1"))) {
    throw new Error("Invalid generated AD collection path");
  }
  return path;
}

function checkedRegistryLocation(options: BeaconRegistryLocationOptions): {
  Hive: string; Path: string; Hostname: string;
} {
  if (!REGISTRY_HIVES.has(options.hive)) throw new Error("Unsupported beacon registry hive");
  if (typeof options.path !== "string" || options.path.length > 4_096 || options.path.includes("\0")) {
    throw new Error("Invalid beacon registry path");
  }
  return { Hive: options.hive, Path: options.path, Hostname: checkedHostname(options.hostname) };
}

function checkedRegistryKey(key: string, allowEmpty: boolean): string {
  if (typeof key !== "string" || (!allowEmpty && key.length === 0) || key.length > 512 || key.includes("\0")) {
    throw new Error("Invalid beacon registry key or value name");
  }
  return key;
}

function checkedHostname(hostname: string | undefined): string {
  if (hostname === undefined) return "";
  if (typeof hostname !== "string" || hostname.length > 255 || hostname.includes("\0")) {
    throw new Error("Invalid remote hostname");
  }
  return hostname;
}

function checkedServiceName(name: string): string {
  if (typeof name !== "string" || name.length === 0 || name.length > 512 || name.includes("\0")) {
    throw new Error("Invalid Windows service name");
  }
  return name;
}

function beaconRegistryWriteFields(value: SessionRegistryWriteValue): {
  StringValue: string; ByteValue: Buffer; DWordValue: number; QWordValue: string; Type: sliverpb.RegistryType;
} {
  switch (value?.type) {
    case "string":
      if (typeof value.value !== "string" || Buffer.byteLength(value.value) > REGISTRY_VALUE_MAX_BYTES) {
        throw new Error("Invalid beacon registry string value");
      }
      return { StringValue: value.value, ByteValue: Buffer.alloc(0), DWordValue: 0,
        QWordValue: "0", Type: sliverpb.RegistryType.String };
    case "binary":
      if (!Buffer.isBuffer(value.value) || value.value.length > REGISTRY_VALUE_MAX_BYTES) {
        throw new Error("Invalid beacon registry binary value");
      }
      return { StringValue: "", ByteValue: Buffer.from(value.value), DWordValue: 0,
        QWordValue: "0", Type: sliverpb.RegistryType.Binary };
    case "dword":
      if (!Number.isInteger(value.value) || value.value < 0 || value.value > 0xffff_ffff) {
        throw new Error("Invalid beacon registry DWORD value");
      }
      return { StringValue: "", ByteValue: Buffer.alloc(0), DWordValue: value.value,
        QWordValue: "0", Type: sliverpb.RegistryType.DWORD };
    case "qword":
      if (typeof value.value !== "string" || !/^\d+$/u.test(value.value) ||
        value.value.length > 20 || BigInt(value.value) > 0xffff_ffff_ffff_ffffn) {
        throw new Error("Invalid beacon registry QWORD value");
      }
      return { StringValue: "", ByteValue: Buffer.alloc(0), DWordValue: 0,
        QWordValue: value.value, Type: sliverpb.RegistryType.QWORD };
    default:
      throw new Error("Unsupported beacon registry value type");
  }
}

function checkedSliceCount(value: number, maximum: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new Error(`${label} must be between 1 and ${maximum}`);
  }
  return value;
}

function beaconTextSlice(options: BeaconTextSliceOptions, tail: boolean): { MaxBytes: string; MaxLines: string } {
  const hasBytes = options.bytes !== undefined;
  const hasLines = options.lines !== undefined;
  if (hasBytes === hasLines) throw new Error("Choose either bytes or lines");
  if (tail && !hasBytes) {
    // The pinned implant reads the whole file before applying a negative
    // MaxLines value, so line-mode tail cannot have a reliable memory bound.
    throw new Error("Beacon tail currently supports bounded bytes only");
  }
  if (hasBytes) {
    const count = checkedSliceCount(options.bytes!, BEACON_TEXT_READ_MAX_BYTES, "Byte count");
    return { MaxBytes: String(tail ? -count : count), MaxLines: "0" };
  }
  const count = checkedSliceCount(options.lines!, BEACON_TEXT_READ_MAX_LINES, "Line count");
  return { MaxBytes: String(BEACON_TEXT_READ_PROBE_BYTES), MaxLines: String(count) };
}

function isByteArray(value: unknown): value is Uint8Array {
  return ArrayBuffer.isView(value) && (value as Uint8Array).BYTES_PER_ELEMENT === 1 &&
    typeof (value as Uint8Array).fill === "function";
}

function verifyBofTaskContent(
  task: clientpb.BeaconTask,
  beaconId: string,
  taskId: string,
  description: BofTaskDescription,
): clientpb.BeaconTask {
  if (task.ID === taskId && task.BeaconID === beaconId && task.Description === description &&
    isByteArray(task.Request) && isByteArray(task.Response) &&
    task.Request.length <= BOF_TASK_REQUEST_MAX_BYTES &&
    task.Response.length <= BOF_TASK_RESPONSE_MAX_BYTES &&
    task.Request.length + task.Response.length <= BOF_TASK_CONTENT_MAX_BYTES) return task;
  if (isByteArray(task.Request)) task.Request.fill(0);
  if (isByteArray(task.Response)) task.Response.fill(0);
  throw new Error("The BOF task content did not match the bounded request");
}

function verifyAdCollectorTaskContent(
  task: clientpb.BeaconTask, beaconId: string, taskId: string, kind: "register" | "call", extensionName: string,
): clientpb.BeaconTask {
  const description = kind === "register" ? "RegisterExtensionReq" : "CallExtensionReq";
  const requestLimit = kind === "register" ? AD_EXTENSION_MAX_BYTES + 1024 : AD_EXTENSION_ARGS_MAX_BYTES + 1024;
  if (task.ID === taskId && task.BeaconID === beaconId && task.Description === description &&
      isByteArray(task.Request) && isByteArray(task.Response) &&
      task.Request.length <= requestLimit && task.Response.length <= AD_EXTENSION_TASK_RESPONSE_MAX_BYTES) {
    try {
      const request = sliverpb.Envelope.decode(task.Request).Data;
      const name = kind === "register"
        ? sliverpb.RegisterExtensionReq.decode(request).Name
        : sliverpb.CallExtensionReq.decode(request).Name;
      if (name === extensionName) return task;
    } catch {
      // Reject malformed or mismatched task requests below.
    }
  }
  if (isByteArray(task.Request)) task.Request.fill(0);
  if (isByteArray(task.Response)) task.Response.fill(0);
  throw new Error("The AD collector task content did not match the bounded request");
}

interface NativeExtensionArtifactSdk {
  registerNativeExtensionSession?: (sessionId: string, extension: {
    name: string; data: Buffer; os: "windows"; init?: string;
  }, timeoutSeconds: number) => Promise<sliverpb.RegisterExtension>;
  registerNativeExtensionBeacon?: (beaconId: string, extension: {
    name: string; data: Buffer; os: "windows"; init?: string;
  }, timeoutSeconds: number) => Promise<sliverpb.RegisterExtension>;
  fetchNativeExtensionRegistrationTask?: (
    beaconId: string, taskId: string, expectedExtensionName: string, timeoutSeconds: number,
  ) => Promise<clientpb.BeaconTask>;
}

function verifyBeaconTaskContent(
  task: clientpb.BeaconTask,
  beaconId: string,
  taskId: string,
  description: string,
): clientpb.BeaconTask {
  if (task?.ID === taskId && task.BeaconID === beaconId && task.Description === description &&
    isByteArray(task.Request) && isByteArray(task.Response) &&
    task.Request.length <= BEACON_TASK_CONTENT_REQUEST_MAX_BYTES &&
    task.Response.length <= BEACON_TASK_CONTENT_RESPONSE_MAX_BYTES &&
    task.Request.length + task.Response.length <= BEACON_TASK_CONTENT_MAX_BYTES) return task;
  if (isByteArray(task?.Request)) task.Request.fill(0);
  if (isByteArray(task?.Response)) task.Response.fill(0);
  throw new Error("The beacon task content did not match the bounded request");
}

/**
 * Adds narrow passive inventory reads and reviewed beacon task wrappers.
 * `interactBeacon` deliberately remains outside SliverClientAdapter.
 */
export function adaptSliverClient(client: SliverClient): SliverClientAdapter {
  const native = client as SliverClient & NativeExtensionArtifactSdk;
  return Object.assign(client, {
    nativeExtensionArtifactTransportAvailable:
      typeof native.registerNativeExtensionSession === "function" &&
      typeof native.registerNativeExtensionBeacon === "function" &&
      typeof native.fetchNativeExtensionRegistrationTask === "function",
    getPivotGraph: () => withTimeoutSignal(10, (signal) => client.rpc.pivotGraph({}, { signal })),
    getExternalBuilders: () => withTimeoutSignal(10, (signal) => client.rpc.builders({}, { signal })),
    getCrackstations: () => withTimeoutSignal(10, (signal) => client.rpc.crackstations({}, { signal })),
    crack: (command: clientpb.CrackCommand, timeoutSeconds: number) => withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.crack(command, { signal })),
    crackJobs: (timeoutSeconds = 10) => withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.crackJobs({}, { signal })),
    crackJobById: (id: string, timeoutSeconds = 15) => withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.crackJobByID({ ID: id }, { signal })),
    crackJobControl: async (action: "cancel" | "pause" | "resume" | "remove", id: string) => {
      const request = { ID: id };
      if (action === "cancel") return withTimeoutSignal(15, (signal) => client.rpc.crackJobCancel(request, { signal }));
      if (action === "pause") return withTimeoutSignal(15, (signal) => client.rpc.crackJobPause(request, { signal }));
      if (action === "resume") return withTimeoutSignal(15, (signal) => client.rpc.crackJobResume(request, { signal }));
      await withTimeoutSignal(15, (signal) => client.rpc.crackJobDelete(request, { signal }));
      return undefined;
    },
    crackTop: () => withTimeoutSignal(10, (signal) => client.rpc.crackTop({}, { signal })),
    crackstationBenchmarks: () => withTimeoutSignal(10, (signal) => client.rpc.crackstationBenchmarks({}, { signal })),
    crackFilesList: (type: clientpb.CrackFileType) => withTimeoutSignal(10, (signal) => client.rpc.crackFilesList({ Type: type }, { signal })),
    crackFileCreate: (file: clientpb.CrackFile) => withTimeoutSignal(20, (signal) => client.rpc.crackFileCreate(file, { signal })),
    crackFileChunkUpload: async (chunk: clientpb.CrackFileChunk) => {
      await withTimeoutSignal(30, (signal) => client.rpc.crackFileChunkUpload(chunk, { signal }));
    },
    crackFileComplete: async (file: clientpb.CrackFile) => {
      await withTimeoutSignal(60, (signal) => client.rpc.crackFileComplete(file, { signal }));
    },
    crackFileDelete: async (file: clientpb.CrackFile) => {
      await withTimeoutSignal(15, (signal) => client.rpc.crackFileDelete(file, { signal }));
    },
    pwdBeacon: (beaconId: string, timeoutSeconds: number) =>
      client.interactBeacon(beaconId).pwd(timeoutSeconds),
    // InteractiveBeacon.lsTask intentionally exposes only {id, wait}; it
    // discards the server acknowledgement fields that OperationEngine must
    // verify. Queue this one reviewed RPC directly so the actual Async,
    // BeaconID, TaskID, and Err envelope is preserved for correlation.
    lsBeacon: (beaconId: string, path: string, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.ls({
        Path: path,
        Request: {
          Async: true,
          Timeout: timeoutSecondsToNanoseconds(timeoutSeconds),
          BeaconID: beaconId,
          SessionID: "",
        },
      }, { signal })),
    psBeacon: (beaconId: string, fullInfo: boolean, timeoutSeconds: number) =>
      client.interactBeacon(beaconId).ps(fullInfo, timeoutSeconds),
    ifconfigBeacon: (beaconId: string, timeoutSeconds: number) =>
      client.interactBeacon(beaconId).ifconfig(timeoutSeconds),
    envBeacon: (beaconId: string, name: string, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.getEnv({
        Name: name,
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    whoamiBeacon: (beaconId: string, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.currentTokenOwner({
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    netstatBeacon: (beaconId: string, options: BeaconNetstatOptions, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.netstat({
        TCP: options.tcp,
        UDP: options.udp,
        IP4: options.ip4,
        IP6: options.ip6,
        Listening: options.listen,
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    mountBeacon: (beaconId: string, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.mount({
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    memfilesBeacon: (beaconId: string, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.memfilesList({
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    catBeacon: (beaconId: string, path: string, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.download({
        Path: checkedPath(path),
        RestrictedToFile: true,
        Recurse: false,
        MaxBytes: String(BEACON_TEXT_READ_PROBE_BYTES),
        MaxLines: "0",
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    uploadAdCollectionBeacon: async (beaconId: string, path: string, script: Buffer, timeoutSeconds: number) => {
      if (!Buffer.isBuffer(script) || !script.length || script.length > 4 * 1024 * 1024) {
        throw new Error("Invalid PowerShell AD collector size");
      }
      const payload = gzipSync(script);
      try {
        return await withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.upload({
          Path: checkedAdCollectionPath(path, true),
          Encoder: "gzip",
          Data: payload,
          IsIOC: false,
          FileName: "",
          IsDirectory: false,
          Overwrite: false,
          Request: beaconTaskRequest(beaconId, timeoutSeconds),
        }, { signal }));
      } finally { payload.fill(0); }
    },
    rmAdCollectionBeacon: (beaconId: string, path: string, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.rm({
        Path: checkedAdCollectionPath(path), Recursive: false, Force: true,
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    downloadAdCollectionBeacon: (beaconId: string, path: string, maxBytes: number, timeoutSeconds: number) => {
      if (!Number.isSafeInteger(maxBytes) || maxBytes !== 12 * 1024 * 1024 + 1) {
        throw new Error("Invalid AD collection download limit");
      }
      return withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.download({
        Path: checkedPath(path),
        Start: "0",
        Stop: "0",
        RestrictedToFile: true,
        Recurse: false,
        MaxBytes: String(maxBytes),
        MaxLines: "0",
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal }));
    },
    fetchAdCollectionBeaconTask: async (taskId: string, timeoutSeconds: number) => {
      if (!TASK_ID.test(taskId)) throw new Error("Invalid AD collection task ID");
      const task = await withTimeoutSignal(timeoutSeconds, (signal) =>
        client.rpc.getBeaconTaskContent({ ID: taskId }, { signal }));
      // The public SDK exposes task content on the 16 MiB control channel.
      // This fetch is only for one capped DownloadReq, never assembly content.
      if (task.Request.length > 4096 || task.Response.length > 15 * 1024 * 1024) {
        task.Request.fill(0);
        task.Response.fill(0);
        throw new Error("AD collection task exceeds its bounded response limit");
      }
      return task;
    },
    headBeacon: (beaconId: string, path: string, options: BeaconTextSliceOptions, timeoutSeconds: number) => {
      const slice = beaconTextSlice(options, false);
      return withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.download({
        Path: checkedPath(path),
        RestrictedToFile: true,
        Recurse: false,
        ...slice,
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal }));
    },
    tailBeacon: (beaconId: string, path: string, options: BeaconTextSliceOptions, timeoutSeconds: number) => {
      const slice = beaconTextSlice(options, true);
      return withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.download({
        Path: checkedPath(path),
        RestrictedToFile: true,
        Recurse: false,
        ...slice,
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal }));
    },
    grepBeacon: (beaconId: string, options: BeaconGrepOptions, timeoutSeconds: number) => {
      if (typeof options.pattern !== "string" || options.pattern.length === 0 || options.pattern.length > 1_024 ||
        !Number.isSafeInteger(options.before) || options.before < 0 || options.before > 64 ||
        !Number.isSafeInteger(options.after) || options.after < 0 || options.after > 64) {
        throw new Error("Invalid beacon grep options");
      }
      return withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.grep({
        SearchPattern: options.pattern,
        Path: checkedPath(options.path),
        Recursive: options.recursive,
        LinesBefore: options.before,
        LinesAfter: options.after,
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal }));
    },
    registryReadBeacon: (beaconId: string, options: BeaconRegistryKeyOptions, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.registryRead({
        ...checkedRegistryLocation(options),
        Key: checkedRegistryKey(options.key, true),
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    registryListSubkeysBeacon: (beaconId: string, options: BeaconRegistryLocationOptions, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.registryListSubKeys({
        ...checkedRegistryLocation(options),
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    registryListValuesBeacon: (beaconId: string, options: BeaconRegistryLocationOptions, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.registryListValues({
        ...checkedRegistryLocation(options),
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    registryWriteBeacon: (beaconId: string, options: BeaconRegistryWriteOptions, timeoutSeconds: number) => {
      const location = checkedRegistryLocation(options);
      const key = checkedRegistryKey(options.key, true);
      const fields = beaconRegistryWriteFields(options.value);
      const dispose = (): void => { fields.ByteValue.fill(0); };
      return withTimeoutSignal(timeoutSeconds, async (signal) => {
        try {
          return await client.rpc.registryWrite({
            ...location, Key: key, ...fields,
            Request: beaconTaskRequest(beaconId, timeoutSeconds),
          }, { signal });
        } finally {
          dispose();
        }
      }).finally(dispose);
    },
    registryCreateBeacon: (beaconId: string, options: BeaconRegistryKeyOptions, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.registryCreateKey({
        ...checkedRegistryLocation(options),
        Key: checkedRegistryKey(options.key, false),
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    registryDeleteBeacon: (beaconId: string, options: BeaconRegistryKeyOptions, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.registryDeleteKey({
        ...checkedRegistryLocation(options),
        Key: checkedRegistryKey(options.key, false),
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    servicesBeacon: (beaconId: string, options: BeaconServicesOptions, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.services({
        Hostname: checkedHostname(options.hostname),
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    serviceDetailBeacon: (beaconId: string, options: BeaconServiceNameOptions, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.serviceDetail({
        ServiceInfo: { Hostname: checkedHostname(options.hostname), ServiceName: checkedServiceName(options.name) },
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    serviceStartBeacon: (beaconId: string, options: BeaconServiceNameOptions, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.startServiceByName({
        ServiceInfo: { Hostname: checkedHostname(options.hostname), ServiceName: checkedServiceName(options.name) },
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    serviceStopBeacon: (beaconId: string, options: BeaconServiceNameOptions, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.stopService({
        ServiceInfo: { Hostname: checkedHostname(options.hostname), ServiceName: checkedServiceName(options.name) },
        Request: beaconTaskRequest(beaconId, timeoutSeconds),
      }, { signal })),
    callBofSession: (sessionId: string, object: Buffer, argumentsBuffer: Buffer, entrypoint: string, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.callExtension({
        Name: createHash("sha256").update(object).digest("hex"),
        BOFData: object,
        Args: argumentsBuffer,
        Export: entrypoint,
        IsBOF: true,
        WantBOFOutputs: true,
        ServerStore: false,
        Request: { Async: false, Timeout: timeoutSecondsToNanoseconds(timeoutSeconds), SessionID: sessionId, BeaconID: "" },
      }, { signal })),
    callBofBeacon: (beaconId: string, object: Buffer, argumentsBuffer: Buffer, entrypoint: string, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.callExtension({
        Name: createHash("sha256").update(object).digest("hex"),
        BOFData: object,
        Args: argumentsBuffer,
        Export: entrypoint,
        IsBOF: true,
        WantBOFOutputs: true,
        ServerStore: false,
        Request: { Async: true, Timeout: timeoutSecondsToNanoseconds(timeoutSeconds), SessionID: "", BeaconID: beaconId },
      }, { signal })),
    // The SDK task-content channel is capped at 80 KiB, while server-saved
    // requests can contain large artifacts. Fetch the one exact task through
    // the 16 MiB control channel and reject oversized content before use.
    fetchBeaconTaskContent: async (beaconId: string, taskId: string, description: string, timeoutSeconds = 30) => {
      if (!TASK_ID.test(beaconId) || !TASK_ID.test(taskId) || !TASK_DESCRIPTION.test(description)) {
        throw new Error("Invalid beacon task identity");
      }
      const task = await withTimeoutSignal(timeoutSeconds, (signal) =>
        client.rpc.getBeaconTaskContent({ ID: taskId }, { signal }));
      return verifyBeaconTaskContent(task, beaconId, taskId, description);
    },
    // GetBeaconTaskContent includes the original request, which embeds the BOF
    // object. The SDK's task-content channel permits only 80 KiB total, even
    // when the BOF response is small. This BOF-only exception uses the control
    // channel's 16 MiB receive bound, then checks exact identity and byte caps.
    fetchBofBeaconTask: async (beaconId: string, taskId: string, description: BofTaskDescription, timeoutSeconds = 30) => {
      if (!TASK_ID.test(beaconId) || !TASK_ID.test(taskId) ||
        (description !== "CallExtensionReq" && description !== "RegisterExtensionReq")) {
        throw new Error("Invalid BOF task identity");
      }
      const task = await withTimeoutSignal(timeoutSeconds, (signal) =>
        client.rpc.getBeaconTaskContent({ ID: taskId }, { signal }));
      return verifyBofTaskContent(task, beaconId, taskId, description);
    },
    registerBofLoaderSession: (sessionId: string, loader: Buffer, init: string, os: string, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.registerExtension({
        Name: createHash("sha256").update(loader).digest("hex"),
        Data: loader,
        Init: init,
        OS: os,
        Request: { Async: false, Timeout: timeoutSecondsToNanoseconds(timeoutSeconds), SessionID: sessionId, BeaconID: "" },
      }, { signal })),
    registerBofLoaderBeacon: (beaconId: string, loader: Buffer, init: string, os: string, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.registerExtension({
        Name: createHash("sha256").update(loader).digest("hex"),
        Data: loader,
        Init: init,
        OS: os,
        Request: { Async: true, Timeout: timeoutSecondsToNanoseconds(timeoutSeconds), SessionID: "", BeaconID: beaconId },
      }, { signal })),
    callLegacyBofSession: (sessionId: string, loader: Buffer, argumentsBuffer: Buffer, exportName: string, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.callExtension({
        Name: createHash("sha256").update(loader).digest("hex"),
        BOFData: Buffer.alloc(0),
        Args: argumentsBuffer,
        Export: exportName,
        IsBOF: false,
        WantBOFOutputs: false,
        ServerStore: false,
        Request: { Async: false, Timeout: timeoutSecondsToNanoseconds(timeoutSeconds), SessionID: sessionId, BeaconID: "" },
      }, { signal })),
    callLegacyBofBeacon: (beaconId: string, loader: Buffer, argumentsBuffer: Buffer, exportName: string, timeoutSeconds: number) =>
      withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.callExtension({
        Name: createHash("sha256").update(loader).digest("hex"),
        BOFData: Buffer.alloc(0),
        Args: argumentsBuffer,
        Export: exportName,
        IsBOF: false,
        WantBOFOutputs: false,
        ServerStore: false,
        Request: { Async: true, Timeout: timeoutSecondsToNanoseconds(timeoutSeconds), SessionID: "", BeaconID: beaconId },
      }, { signal })),
    registerAdCollectorSession: (sessionId: string, extension: Buffer, timeoutSeconds: number) => {
      if (!Buffer.isBuffer(extension) || !extension.length || extension.length > AD_EXTENSION_MAX_BYTES) {
        throw new Error("Invalid bounded AD collector DLL");
      }
      const native = client as SliverClient & NativeExtensionArtifactSdk;
      if (!native.registerNativeExtensionSession) throw new Error("The Sliver client SDK lacks native extension artifact transport");
      return native.registerNativeExtensionSession(sessionId, {
        name: createHash("sha256").update(extension).digest("hex"), data: extension, os: "windows", init: "",
      }, timeoutSeconds);
    },
    registerAdCollectorBeacon: (beaconId: string, extension: Buffer, timeoutSeconds: number) => {
      if (!Buffer.isBuffer(extension) || !extension.length || extension.length > AD_EXTENSION_MAX_BYTES) {
        throw new Error("Invalid bounded AD collector DLL");
      }
      const native = client as SliverClient & NativeExtensionArtifactSdk;
      if (!native.registerNativeExtensionBeacon) throw new Error("The Sliver client SDK lacks native extension artifact transport");
      return native.registerNativeExtensionBeacon(beaconId, {
        name: createHash("sha256").update(extension).digest("hex"), data: extension, os: "windows", init: "",
      }, timeoutSeconds);
    },
    callAdCollectorSession: (sessionId: string, extensionName: string, args: Buffer, timeoutSeconds: number) => {
      if (!/^[a-f0-9]{64}$/u.test(extensionName) || !Buffer.isBuffer(args) || !args.length || args.length > AD_EXTENSION_ARGS_MAX_BYTES) {
        throw new Error("Invalid bounded AD collector request");
      }
      return withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.callExtension({
        Name: extensionName, BOFData: Buffer.alloc(0), Args: args, Export: AD_EXTENSION_EXPORT,
        IsBOF: false, WantBOFOutputs: false, ServerStore: false,
        Request: { Async: false, Timeout: timeoutSecondsToNanoseconds(timeoutSeconds), SessionID: sessionId, BeaconID: "" },
      }, { signal }));
    },
    callAdCollectorBeacon: (beaconId: string, extensionName: string, args: Buffer, timeoutSeconds: number) => {
      if (!/^[a-f0-9]{64}$/u.test(extensionName) || !Buffer.isBuffer(args) || !args.length || args.length > AD_EXTENSION_ARGS_MAX_BYTES) {
        throw new Error("Invalid bounded AD collector request");
      }
      return withTimeoutSignal(timeoutSeconds, (signal) => client.rpc.callExtension({
        Name: extensionName, BOFData: Buffer.alloc(0), Args: args, Export: AD_EXTENSION_EXPORT,
        IsBOF: false, WantBOFOutputs: false, ServerStore: false,
        Request: { Async: true, Timeout: timeoutSecondsToNanoseconds(timeoutSeconds), SessionID: "", BeaconID: beaconId },
      }, { signal }));
    },
    fetchAdCollectorBeaconTask: async (beaconId: string, taskId: string, kind: "register" | "call", extensionName: string, timeoutSeconds: number) => {
      if (!TASK_ID.test(beaconId) || !TASK_ID.test(taskId) || !/^[a-f0-9]{64}$/u.test(extensionName) ||
          (kind !== "register" && kind !== "call")) {
        throw new Error("Invalid AD collector task identity");
      }
      if (kind === "register") {
        const native = client as SliverClient & NativeExtensionArtifactSdk;
        if (!native.fetchNativeExtensionRegistrationTask) throw new Error("The Sliver client SDK lacks native extension artifact transport");
        const task = await native.fetchNativeExtensionRegistrationTask(beaconId, taskId, extensionName, timeoutSeconds);
        return verifyAdCollectorTaskContent(task, beaconId, taskId, kind, extensionName);
      }
      const task = await withTimeoutSignal(timeoutSeconds, (signal) =>
        client.rpc.getBeaconTaskContent({ ID: taskId }, { signal }));
      return verifyAdCollectorTaskContent(task, beaconId, taskId, kind, extensionName);
    },
  });
}

export function createSliverClientAdapter(config: SliverClientConfig): SliverClientAdapter {
  return adaptSliverClient(new SliverClient(config));
}
