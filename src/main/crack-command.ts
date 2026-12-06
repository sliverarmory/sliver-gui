import { clientpb } from "sliver-script";
import {
  CRACK_LIMITS,
  CRACK_OPTION_DEFINITIONS,
  parseCrackRunInput,
  type CrackOptionValue,
  type CrackRunInput,
} from "../shared/crack-contracts.js";
import { CRACK_OPTION_FIELDS } from "./crack-option-fields.js";

const textEncoder = new TextEncoder();
const MAX_COMMAND_BYTES = 6 * 1024 * 1024;
const RESERVED_OPTIONS = new Set([
  "credential", "credential-collection", "include-cracked-credentials", "crackstation", "hash-type",
]);
const CANDIDATE_QUERY_CONFLICTS = new Set([
  "benchmark", "benchmark-all", "benchmark-min", "benchmark-max", "brain-client", "brain-client-features", "brain-feed",
  "brain-host", "brain-password", "brain-port", "brain-server", "brain-server-timer", "brain-session",
  "brain-session-whitelist", "left", "progress-only", "restore", "restore-file", "restore-position",
  "restore-show-command", "show", "speed-only",
]);
const PRESENCE_FIELDS: Readonly<Record<string, keyof clientpb.CrackCommand>> = {
  "status-timer": "StatusTimerV7",
  "stdin-timeout-abort": "StdinTimeoutAbortV7",
  "outfile-check-timer": "OutfileCheckTimerV7",
  "bitmap-min": "BitmapMinV7",
  "bitmap-max": "BitmapMaxV7",
  "hwmon-temp-abort": "HwmonTempAbortV7",
  "scrypt-tmto": "ScryptTMTOV7",
  "brain-server-timer": "BrainServerTimerV7",
  "hccapx-message-pair": "HccapxMessagePairV7",
  "nonce-error-corrections": "NonceErrorCorrectionsV7",
  "benchmark-max": "BenchmarkMax",
  "veracrypt-pim-start": "VeracryptPimStart",
  "veracrypt-pim-stop": "VeracryptPimStop",
  "bypass-delay": "BypassDelay",
  "bypass-threshold": "BypassThreshold",
};
const STRING_BYTES_FIELDS = new Set(["markov-hcstat2", "restore-file", "potfile", "stdin"]);
const ENUM_FIELDS = new Set(["attack-mode", "encoding-from", "encoding-to", "outfile-format", "workload-profile"]);

export interface BuiltCrackCommand {
  command: clientpb.CrackCommand;
  timeoutSeconds: number;
  backendInfoOnly: boolean;
  mode: "job" | "dashboard" | "backend-info" | "keyspace" | "total-candidates" | "lookup" | "identify" | "hash-info";
}

/** Mirrors the pinned console's reviewed flag-to-protobuf mapping. */
export function buildCrackCommand(value: CrackRunInput, keyboardMapping?: Buffer): BuiltCrackCommand {
  const input = parseCrackRunInput(value);
  const optionEntries = Object.entries(input.options);
  if (JSON.stringify(input.options).length > MAX_COMMAND_BYTES) throw new Error("Crack options exceed the control-channel budget");
  for (const [name] of optionEntries) {
    if (RESERVED_OPTIONS.has(name)) throw new Error(`Set ${name} in the run selector instead of advanced options`);
    if (name === "segment-size") throw new Error("--segment-size was removed in Hashcat v7");
  }
  const identifyMode = input.options["identify-mode"] === true;
  if (identifyMode && (input.credentialIds.length > 0 || input.credentialCollection)) {
    throw new Error("Identify mode cannot select server credentials");
  }
  if (input.includeCracked && input.credentialIds.length === 0 && !input.credentialCollection) {
    throw new Error("Including cracked credentials requires credential IDs or a collection");
  }
  if (input.options["restore-show-command"] === true &&
    (input.options["restore"] === true || input.options["restore-position"] === true)) {
    throw new Error("Restore command display and restore position are mutually exclusive");
  }
  const command = clientpb.CrackCommand.create({
    HashType: identifyMode ? clientpb.HashType.INVALID : input.hashType,
    HashMode: undefined,
    CredentialIDs: input.credentialIds,
    CredentialCollection: input.credentialCollection?.trim() ?? "",
    IncludeCrackedCredentials: input.includeCracked ?? false,
    Crackstation: input.crackstation?.trim() ?? "",
  });
  const mutable = command as unknown as Record<string, unknown>;
  let timeoutSeconds = 60;
  for (const [name, value] of optionEntries) {
    if (value === undefined) continue;
    if (name === "timeout") {
      const parsed = Number(value);
      if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 86_400) throw new Error("Crack timeout must be 1–86400 seconds");
      timeoutSeconds = parsed;
      continue;
    }
    if (name === "hash-mode") {
      command.HashMode = value as number;
      continue;
    }
    if (name === "keyboard-layout-mapping") {
      if (!keyboardMapping || keyboardMapping.length === 0 || keyboardMapping.length > 1024 * 1024) {
        throw new Error("Select a bounded keyboard layout mapping file before running");
      }
      command.KeyboardLayoutMapping = Buffer.from(keyboardMapping);
      continue;
    }
    if (name === "generate-rules-fun-min" || name === "generate-rules-fun-max") {
      const canonical = name === "generate-rules-fun-min" ? "generate-rules-func-min" : "generate-rules-func-max";
      if (input.options[canonical] !== undefined) continue;
    }
    if (name === "multiply-accel-disabled" && input.options["multiply-accel-disable"] !== undefined) continue;
    const field = CRACK_OPTION_FIELDS[name as keyof typeof CRACK_OPTION_FIELDS];
    if (!field) throw new Error(`Crack option ${name} does not map to a command field`);
    if (ENUM_FIELDS.has(name)) {
      setEnumOption(mutable, name, field, value);
      continue;
    }
    if (name === "rules-file") {
      const files = (value as string[]).map((item) => Buffer.from(textEncoder.encode(item)));
      command.RulesFilesV7 = files;
      command.RulesFile = files[0] ? Buffer.from(files[0]) : Buffer.alloc(0);
      continue;
    }
    if (STRING_BYTES_FIELDS.has(name)) {
      mutable[field] = Buffer.from(textEncoder.encode(value as string));
      continue;
    }
    if (name === "hash") {
      command.Hashes = (value as string[]).slice();
      continue;
    }
    if (name === "input") {
      command.PositionalArguments = (value as string[]).slice();
      continue;
    }
    if (name === "generate-rules-fun-min") {
      command.GenerateRulesFunMin = value as number;
      command.GenerateRulesFuncMinV7 = value as number;
      continue;
    }
    if (name === "generate-rules-fun-max") {
      command.GenerateRulesFunMax = value as number;
      command.GenerateRulesFuncMaxV7 = value as number;
      continue;
    }
    mutable[field] = Array.isArray(value) ? value.slice() : value;
    const presence = PRESENCE_FIELDS[name];
    if (presence) mutable[presence] = value;
    if (name === "hash-info" && value === true && input.options["hash-info-level"] === undefined) command.HashInfoLevel = 1;
    if (name === "backend-info" && value === true && input.options["backend-info-level"] === undefined) command.BackendInfoLevel = 1;
    if (name === "brain-password") command.BrainPasswordV7 = value as string;
    if (name === "generate-rules-func-min") command.GenerateRulesFuncMinV7 = value as number;
    if (name === "generate-rules-func-max") command.GenerateRulesFuncMaxV7 = value as number;
    if (name === "generate-rules-seed" && (value as number) >= 0) command.GenerateRulesSeedV7 = value as number;
    if (name === "brain-client-features") command.BrainClientFeaturesV7 = decimal32(value as string) ?? 0;
    if (name === "brain-session") command.BrainSessionV7 = hex32(value as string);
    if (name === "brain-session-whitelist") {
      const parts = (value as string).split(",");
      const parsed = parts.map((part) => hex32(part));
      if (parsed.every((part) => part !== undefined)) command.BrainSessionWhitelistV7 = parsed as number[];
    }
  }
  if (input.options["hash-info-level"] !== undefined) command.HashInfoLevel = input.options["hash-info-level"] as number;
  if (input.options["backend-info-level"] !== undefined) command.BackendInfoLevel = input.options["backend-info-level"] as number;
  const mode = classifyCrackMode(input, command);
  if ((mode === "backend-info" || mode === "identify") && command.HashMode === undefined) {
    command.HashType = clientpb.HashType.INVALID;
  }
  if (clientpb.CrackCommand.encode(command).finish().length > MAX_COMMAND_BYTES) {
    clearCrackCommandSecrets(command);
    throw new Error("Crack command exceeds the control-channel budget");
  }
  return { command, timeoutSeconds, backendInfoOnly: mode === "backend-info", mode };
}

export function clearCrackCommandSecrets(command: clientpb.CrackCommand): void {
  for (const bytes of [command.MarkovHcstat2, command.RestoreFile, command.Potfile, command.KeyboardLayoutMapping, command.RulesFile, command.Stdin, ...command.RulesFilesV7]) {
    if (bytes) bytes.fill(0);
  }
  command.BrainPassword = "";
  command.BrainPasswordV7 = undefined;
  command.Hashes.length = 0;
  command.PositionalArguments.length = 0;
  command.CredentialIDs.length = 0;
  command.Lookup = "";
}

function classifyCrackMode(input: CrackRunInput, command: clientpb.CrackCommand): BuiltCrackCommand["mode"] {
  const active = (name: string): boolean => {
    const value = input.options[name as keyof CrackRunInput["options"]];
    return value !== undefined && value !== false;
  };
  const selected = [
    active("backend-info") || active("backend-info-level") ? "backend-info" : undefined,
    command.Keyspace ? "keyspace" : undefined,
    command.TotalCandidates ? "total-candidates" : undefined,
    active("lookup") ? "lookup" : undefined,
    command.IdentifyMode ? "identify" : undefined,
    active("hash-info") || active("hash-info-level") ? "hash-info" : undefined,
  ].filter((mode): mode is Exclude<BuiltCrackCommand["mode"], "job" | "dashboard"> => mode !== undefined);
  if (selected.length > 1) throw new Error("Choose one synchronous crack query mode");
  const mode = selected[0];
  if (!mode) {
    if (input.crackstation) throw new Error("An exact crackstation may only be selected for a synchronous query");
    return Object.keys(input.options).some((name) => name !== "timeout" && active(name)) ||
      command.CredentialIDs.length > 0 || command.CredentialCollection !== "" ? "job" : "dashboard";
  }
  if (mode === "backend-info" || mode === "hash-info") {
    const level = mode === "backend-info" ? command.BackendInfoLevel : command.HashInfoLevel;
    if (level < 1 || level > 2) throw new Error(`${mode} level must be 1 or 2`);
    if (input.credentialIds.length || input.credentialCollection) throw new Error(`${mode} cannot select credentials`);
    const allowed = mode === "backend-info"
      ? new Set(["backend-info", "backend-info-level", "timeout"])
      : new Set(["hash-info", "hash-info-level", "hash-mode", "timeout"]);
    for (const name of Object.keys(input.options)) if (active(name) && !allowed.has(name)) throw new Error(`${mode} cannot use --${name}`);
    if (mode === "backend-info" && input.crackstation) throw new Error("Backend information covers all registered crackstations");
    return mode;
  }
  if (mode === "identify") {
    if (input.credentialIds.length || input.credentialCollection) throw new Error("Identify mode cannot select credentials");
    if (command.Hashes.length === 0) throw new Error("Identify mode requires a hash input");
    for (const name of Object.keys(input.options)) if (active(name) && !new Set(["hash", "identify-mode", "timeout"]).has(name)) throw new Error(`Identify mode cannot use --${name}`);
    return mode;
  }
  if (input.credentialIds.length || input.credentialCollection || input.includeCracked) throw new Error(`${mode} query cannot select credentials`);
  if (mode === "lookup" && command.Lookup === "") throw new Error("Lookup candidate cannot be empty");
  for (const name of Object.keys(input.options)) {
    if (!active(name)) continue;
    if (name === "hash" || CANDIDATE_QUERY_CONFLICTS.has(name)) throw new Error(`${mode} query cannot use --${name}`);
    if ((name === "skip" || name === "limit") && mode !== "lookup" && input.options[name] !== "0") {
      throw new Error(`${mode} query cannot use nonzero --${name}`);
    }
  }
  return mode;
}

function setEnumOption(target: Record<string, unknown>, name: string, field: string, value: CrackOptionValue): void {
  if (name === "attack-mode") {
    const aliases: Record<string, number> = { straight: 0, combination: 1, bruteforce: 3, pcfg: 4, "hybrid-wordlist-mask": 6, "hybrid-mask-wordlist": 7, generic: 8, association: 9, "no-attack": 10, hybrid: 12 };
    const parsed = parseEnum(value as string, clientpb.CrackAttackMode as unknown as Record<string, string | number>, aliases);
    if (parsed === undefined) throw new Error("Unsupported crack attack mode");
    target[field] = parsed;
    return;
  }
  if (name === "outfile-format") {
    const parsed = (value as string[]).map((item) => parseEnum(item, clientpb.CrackOutfileFormat as unknown as Record<string, string | number>));
    if (parsed.some((item) => item === undefined)) throw new Error("Unsupported crack outfile format");
    target[field] = parsed;
    return;
  }
  if (name === "workload-profile") {
    const parsed = parseEnum(value as string, clientpb.CrackWorkloadProfile as unknown as Record<string, string | number>);
    if (parsed === undefined) throw new Error("Unsupported crack workload profile");
    target[field] = parsed;
    return;
  }
  if (name === "encoding-from" || name === "encoding-to") {
    const raw = value as string;
    const parsed = parseEnum(raw, clientpb.CrackEncoding as unknown as Record<string, string | number>);
    if (parsed !== undefined) target[field] = parsed;
    if (!/^[0-9]+$/u.test(raw)) target[name === "encoding-from" ? "EncodingFromName" : "EncodingToName"] = raw;
  }
}

function parseEnum(raw: string, values: Record<string, string | number>, aliases: Record<string, number> = {}): number | undefined {
  const numeric = /^-?[0-9]+$/u.test(raw) ? Number(raw) : undefined;
  if (numeric !== undefined && Number.isSafeInteger(numeric)) return numeric;
  const key = raw.trim().toLowerCase();
  if (aliases[key] !== undefined) return aliases[key];
  const normalized = key.replace(/[^a-z0-9]+/gu, "_").toUpperCase();
  const value = values[normalized];
  return typeof value === "number" && normalized !== "UNRECOGNIZED" ? value : undefined;
}
function decimal32(raw: string): number | undefined {
  if (!/^[0-9]+$/u.test(raw)) return undefined;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value <= 0xffff_ffff ? value : undefined;
}
function hex32(raw: string): number | undefined {
  const value = raw.trim().replace(/^0x/iu, "");
  if (!/^[0-9a-f]+$/iu.test(value)) return undefined;
  const number = Number.parseInt(value, 16);
  return Number.isSafeInteger(number) && number <= 0xffff_ffff ? number : undefined;
}

export function supportedCrackOptionNames(): readonly string[] {
  return CRACK_OPTION_DEFINITIONS.map((option) => option.name);
}

export function isCrackSelectorOption(name: string): boolean { return RESERVED_OPTIONS.has(name); }
export const CRACK_COMMAND_MAX_BYTES = MAX_COMMAND_BYTES;
export const CRACK_OPTION_STRING_LIMIT = CRACK_LIMITS.optionString;
