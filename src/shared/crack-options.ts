/** Generated from the pinned Sliver console parity manifest. Keep this checked against protocol:check. */
export interface CrackOptionDefinition {
  readonly name: string;
  readonly type: "bool" | "int32" | "int64" | "string" | "stringArray" | "stringSlice" | "uint32" | "uint64" | "uintSlice";
  readonly usage: string;
  readonly default: string;
  readonly deprecated: boolean;
}

export const CRACK_OPTION_DEFINITIONS = [
  {
    "name": "advice-disable",
    "type": "bool",
    "usage": "disable hashcat advice",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "attack-mode",
    "type": "string",
    "usage": "crack attack mode (straight, combination, bruteforce, pcfg, hybrid-wordlist-mask, hybrid-mask-wordlist, generic, association, no-attack, hybrid, or numeric)",
    "default": "",
    "deprecated": false
  },
  {
    "name": "backend-devices",
    "type": "uintSlice",
    "usage": "backend device IDs",
    "default": "[]",
    "deprecated": false
  },
  {
    "name": "backend-devices-virthost",
    "type": "uint32",
    "usage": "virtual backend host count",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "backend-devices-virtmulti",
    "type": "uint32",
    "usage": "virtual backend device multiplier",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "backend-ignore-cuda",
    "type": "bool",
    "usage": "ignore CUDA backend",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "backend-ignore-hip",
    "type": "bool",
    "usage": "ignore HIP backend",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "backend-ignore-metal",
    "type": "bool",
    "usage": "ignore Metal backend",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "backend-ignore-opencl",
    "type": "bool",
    "usage": "ignore OpenCL backend",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "backend-info",
    "type": "bool",
    "usage": "show registered backend info for all connected crackstations (does not create a job)",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "backend-info-level",
    "type": "uint32",
    "usage": "registered backend information detail level: 1 or 2 (does not create a job)",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "backend-vector-width",
    "type": "uint32",
    "usage": "backend vector width",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "benchmark",
    "type": "bool",
    "usage": "run benchmark",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "benchmark-all",
    "type": "bool",
    "usage": "run full benchmark",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "benchmark-max",
    "type": "uint32",
    "usage": "maximum benchmark runtime",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "benchmark-min",
    "type": "uint32",
    "usage": "minimum benchmark runtime",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "bitmap-max",
    "type": "uint32",
    "usage": "bitmap max",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "bitmap-min",
    "type": "uint32",
    "usage": "bitmap min",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "brain-client",
    "type": "bool",
    "usage": "brain client mode",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "brain-client-features",
    "type": "string",
    "usage": "brain client features",
    "default": "",
    "deprecated": false
  },
  {
    "name": "brain-feed",
    "type": "bool",
    "usage": "brain feed mode",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "brain-host",
    "type": "string",
    "usage": "brain host",
    "default": "",
    "deprecated": false
  },
  {
    "name": "brain-password",
    "type": "string",
    "usage": "brain password",
    "default": "",
    "deprecated": false
  },
  {
    "name": "brain-port",
    "type": "uint32",
    "usage": "brain port",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "brain-server",
    "type": "bool",
    "usage": "brain server mode",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "brain-server-timer",
    "type": "uint32",
    "usage": "brain server timer",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "brain-session",
    "type": "string",
    "usage": "brain session",
    "default": "",
    "deprecated": false
  },
  {
    "name": "brain-session-whitelist",
    "type": "string",
    "usage": "brain session whitelist",
    "default": "",
    "deprecated": false
  },
  {
    "name": "bridge-parameter1",
    "type": "string",
    "usage": "bridge parameter 1",
    "default": "",
    "deprecated": false
  },
  {
    "name": "bridge-parameter2",
    "type": "string",
    "usage": "bridge parameter 2",
    "default": "",
    "deprecated": false
  },
  {
    "name": "bridge-parameter3",
    "type": "string",
    "usage": "bridge parameter 3",
    "default": "",
    "deprecated": false
  },
  {
    "name": "bridge-parameter4",
    "type": "string",
    "usage": "bridge parameter 4",
    "default": "",
    "deprecated": false
  },
  {
    "name": "bypass-delay",
    "type": "uint32",
    "usage": "bypass delay",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "bypass-threshold",
    "type": "uint32",
    "usage": "bypass threshold",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "color-cracked",
    "type": "bool",
    "usage": "color cracked output",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "cpu-affinity",
    "type": "uintSlice",
    "usage": "CPU affinity list",
    "default": "[]",
    "deprecated": false
  },
  {
    "name": "crackstation",
    "type": "string",
    "usage": "target an exact crackstation name or host UUID for a synchronous query",
    "default": "",
    "deprecated": false
  },
  {
    "name": "credential",
    "type": "stringArray",
    "usage": "server credential ID or ID prefix to crack (repeatable)",
    "default": "[]",
    "deprecated": false
  },
  {
    "name": "credential-collection",
    "type": "string",
    "usage": "server credential collection to crack",
    "default": "",
    "deprecated": false
  },
  {
    "name": "custom-charset1",
    "type": "string",
    "usage": "custom charset 1",
    "default": "",
    "deprecated": false
  },
  {
    "name": "custom-charset2",
    "type": "string",
    "usage": "custom charset 2",
    "default": "",
    "deprecated": false
  },
  {
    "name": "custom-charset3",
    "type": "string",
    "usage": "custom charset 3",
    "default": "",
    "deprecated": false
  },
  {
    "name": "custom-charset4",
    "type": "string",
    "usage": "custom charset 4",
    "default": "",
    "deprecated": false
  },
  {
    "name": "custom-charset5",
    "type": "string",
    "usage": "custom charset 5",
    "default": "",
    "deprecated": false
  },
  {
    "name": "custom-charset6",
    "type": "string",
    "usage": "custom charset 6",
    "default": "",
    "deprecated": false
  },
  {
    "name": "custom-charset7",
    "type": "string",
    "usage": "custom charset 7",
    "default": "",
    "deprecated": false
  },
  {
    "name": "custom-charset8",
    "type": "string",
    "usage": "custom charset 8",
    "default": "",
    "deprecated": false
  },
  {
    "name": "debug-file",
    "type": "string",
    "usage": "debug file path or identifier",
    "default": "",
    "deprecated": false
  },
  {
    "name": "debug-mode",
    "type": "uint32",
    "usage": "debug mode mask",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "deprecated-check-disable",
    "type": "bool",
    "usage": "disable deprecated check",
    "default": "false",
    "deprecated": true
  },
  {
    "name": "dynamic-x",
    "type": "bool",
    "usage": "enable dynamic-X mode",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "encoding-from",
    "type": "string",
    "usage": "input encoding name (legacy enum names and numbers are also accepted)",
    "default": "",
    "deprecated": false
  },
  {
    "name": "encoding-to",
    "type": "string",
    "usage": "output encoding name (legacy enum names and numbers are also accepted)",
    "default": "",
    "deprecated": false
  },
  {
    "name": "encrypt-with-pubkey",
    "type": "string",
    "usage": "public key path or identifier used to encrypt output",
    "default": "",
    "deprecated": false
  },
  {
    "name": "force",
    "type": "bool",
    "usage": "ignore warnings",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "generate-rules",
    "type": "uint32",
    "usage": "generate rules",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "generate-rules-fun-max",
    "type": "uint32",
    "usage": "deprecated alias for generate-rules-func-max",
    "default": "0",
    "deprecated": true
  },
  {
    "name": "generate-rules-fun-min",
    "type": "uint32",
    "usage": "deprecated alias for generate-rules-func-min",
    "default": "0",
    "deprecated": true
  },
  {
    "name": "generate-rules-func-max",
    "type": "uint32",
    "usage": "generate rules function max",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "generate-rules-func-min",
    "type": "uint32",
    "usage": "generate rules function min",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "generate-rules-func-sel",
    "type": "string",
    "usage": "generate rules function selection",
    "default": "",
    "deprecated": false
  },
  {
    "name": "generate-rules-seed",
    "type": "int32",
    "usage": "generate rules seed",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "hash",
    "type": "stringArray",
    "usage": "hashes to crack (repeatable)",
    "default": "[]",
    "deprecated": false
  },
  {
    "name": "hash-copy",
    "type": "bool",
    "usage": "copy hashes",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "hash-info",
    "type": "bool",
    "usage": "show hash information from an idle crackstation (does not create a job)",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "hash-info-level",
    "type": "uint32",
    "usage": "hash information detail level: 1 or 2 (does not create a job)",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "hash-mode",
    "type": "uint32",
    "usage": "canonical numeric hashcat mode (overrides hash-type)",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "hash-type",
    "type": "string",
    "usage": "hashcat hash type (number or enum name)",
    "default": "",
    "deprecated": false
  },
  {
    "name": "hccapx-message-pair",
    "type": "uint32",
    "usage": "hccapx message pair",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "hex-charset",
    "type": "bool",
    "usage": "treat charset as hex",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "hex-salt",
    "type": "bool",
    "usage": "treat salt as hex",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "hex-wordlist",
    "type": "bool",
    "usage": "treat wordlist as hex",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "hook-threads",
    "type": "uint32",
    "usage": "hook threads",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "hwmon-disable",
    "type": "bool",
    "usage": "disable hardware monitoring",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "hwmon-temp-abort",
    "type": "uint32",
    "usage": "hardware monitor temperature abort",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "identify",
    "type": "string",
    "usage": "deprecated: legacy positional input",
    "default": "",
    "deprecated": true
  },
  {
    "name": "identify-mode",
    "type": "bool",
    "usage": "identify hash types on an idle crackstation (does not create a job)",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "include-cracked-credentials",
    "type": "bool",
    "usage": "include credentials already marked as cracked",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "increment",
    "type": "bool",
    "usage": "incremental mode",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "increment-inverse",
    "type": "bool",
    "usage": "inverse incremental mode",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "increment-max",
    "type": "uint32",
    "usage": "increment max",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "increment-min",
    "type": "uint32",
    "usage": "increment min",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "induction-dir",
    "type": "string",
    "usage": "induction directory path or identifier",
    "default": "",
    "deprecated": false
  },
  {
    "name": "input",
    "type": "stringArray",
    "usage": "ordered positional hashcat inputs (repeatable)",
    "default": "[]",
    "deprecated": false
  },
  {
    "name": "keep-guessing",
    "type": "bool",
    "usage": "keep guessing",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "kernel-accel",
    "type": "uint32",
    "usage": "kernel acceleration",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "kernel-loops",
    "type": "uint32",
    "usage": "kernel loops",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "kernel-threads",
    "type": "uint32",
    "usage": "kernel threads",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "keyboard-layout-mapping",
    "type": "string",
    "usage": "local keyboard layout mapping file",
    "default": "",
    "deprecated": false
  },
  {
    "name": "keyspace",
    "type": "bool",
    "usage": "calculate keyspace on an idle crackstation and return it (does not create a job)",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "left",
    "type": "bool",
    "usage": "show uncracked hashes",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "limit",
    "type": "uint64",
    "usage": "limit count",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "logfile-disable",
    "type": "bool",
    "usage": "disable logfile",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "lookup",
    "type": "string",
    "usage": "locate a candidate in the attack on an idle crackstation (does not create a job)",
    "default": "",
    "deprecated": false
  },
  {
    "name": "loopback",
    "type": "bool",
    "usage": "use loopback mode",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "machine-readable",
    "type": "bool",
    "usage": "machine readable output",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "markov-classic",
    "type": "bool",
    "usage": "use classic markov",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "markov-disable",
    "type": "bool",
    "usage": "disable markov mode",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "markov-hcstat2",
    "type": "string",
    "usage": "markov hcstat2 filename or identifier",
    "default": "",
    "deprecated": false
  },
  {
    "name": "markov-inverse",
    "type": "bool",
    "usage": "use inverse markov",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "markov-threshold",
    "type": "uint32",
    "usage": "markov threshold",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "metal-compiler-runtime",
    "type": "uint32",
    "usage": "Metal compiler runtime",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "multiply-accel-disable",
    "type": "bool",
    "usage": "disable multiply accel",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "multiply-accel-disabled",
    "type": "bool",
    "usage": "deprecated alias for multiply-accel-disable",
    "default": "false",
    "deprecated": true
  },
  {
    "name": "nonce-error-corrections",
    "type": "uint32",
    "usage": "nonce error corrections",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "opencl-device-types",
    "type": "uintSlice",
    "usage": "OpenCL device types",
    "default": "[]",
    "deprecated": false
  },
  {
    "name": "optimized-kernel-enable",
    "type": "bool",
    "usage": "enable optimized kernels",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "outfile",
    "type": "string",
    "usage": "outfile path or identifier",
    "default": "",
    "deprecated": false
  },
  {
    "name": "outfile-autohex-disable",
    "type": "bool",
    "usage": "disable outfile autohex",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "outfile-check-dir",
    "type": "string",
    "usage": "outfile-check directory path or identifier",
    "default": "",
    "deprecated": false
  },
  {
    "name": "outfile-check-timer",
    "type": "uint32",
    "usage": "outfile check timer interval (seconds)",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "outfile-format",
    "type": "stringSlice",
    "usage": "outfile formats (hash-salt, plain, hex-plain, crack-pos, timestamp-absolute, timestamp-relative, or numeric)",
    "default": "[]",
    "deprecated": false
  },
  {
    "name": "outfile-json",
    "type": "bool",
    "usage": "write outfile records as JSON",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "pipeline-stats",
    "type": "bool",
    "usage": "show pipeline statistics",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "potfile",
    "type": "string",
    "usage": "potfile path or identifier",
    "default": "",
    "deprecated": false
  },
  {
    "name": "potfile-disable",
    "type": "bool",
    "usage": "disable potfile",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "progress-only",
    "type": "bool",
    "usage": "show progress only",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "quiet",
    "type": "bool",
    "usage": "quiet mode",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "remove",
    "type": "bool",
    "usage": "remove cracked hashes",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "remove-timer",
    "type": "uint32",
    "usage": "remove timer interval (seconds)",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "restore",
    "type": "bool",
    "usage": "restore session",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "restore-disable",
    "type": "bool",
    "usage": "disable restore",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "restore-file",
    "type": "string",
    "usage": "restore file path or identifier",
    "default": "",
    "deprecated": false
  },
  {
    "name": "restore-position",
    "type": "bool",
    "usage": "restore from the stored position",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "restore-show-command",
    "type": "bool",
    "usage": "display the stored restore command and stop",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "rule-left",
    "type": "string",
    "usage": "left combinator rule",
    "default": "",
    "deprecated": false
  },
  {
    "name": "rule-right",
    "type": "string",
    "usage": "right combinator rule",
    "default": "",
    "deprecated": false
  },
  {
    "name": "rules-file",
    "type": "stringArray",
    "usage": "rules file content or identifier (repeatable)",
    "default": "[]",
    "deprecated": false
  },
  {
    "name": "runtime",
    "type": "uint32",
    "usage": "runtime in seconds",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "scrypt-tmto",
    "type": "uint32",
    "usage": "scrypt tmto",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "seekdb-path",
    "type": "string",
    "usage": "seek database path or identifier",
    "default": "",
    "deprecated": false
  },
  {
    "name": "segment-size",
    "type": "uint32",
    "usage": "deprecated: removed in Hashcat v7",
    "default": "0",
    "deprecated": true
  },
  {
    "name": "self-test-disable",
    "type": "bool",
    "usage": "disable self-test",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "separator",
    "type": "string",
    "usage": "separator character",
    "default": "",
    "deprecated": false
  },
  {
    "name": "session",
    "type": "string",
    "usage": "session name",
    "default": "",
    "deprecated": false
  },
  {
    "name": "show",
    "type": "bool",
    "usage": "show cracked hashes",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "skip",
    "type": "uint64",
    "usage": "skip count",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "slow-candidates",
    "type": "bool",
    "usage": "slow candidates",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "speed-only",
    "type": "bool",
    "usage": "show speed only",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "spin-damp",
    "type": "uint32",
    "usage": "spin damp",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "status",
    "type": "bool",
    "usage": "enable status",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "status-json",
    "type": "bool",
    "usage": "emit status in JSON",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "status-timer",
    "type": "uint32",
    "usage": "status timer interval (seconds)",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "stdin",
    "type": "string",
    "usage": "data supplied to hashcat standard input",
    "default": "",
    "deprecated": false
  },
  {
    "name": "stdin-timeout-abort",
    "type": "uint32",
    "usage": "abort after stdin timeout (seconds)",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "task-time-breakdown",
    "type": "bool",
    "usage": "show task time breakdown",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "timeout",
    "type": "int64",
    "usage": "grpc timeout in seconds",
    "default": "60",
    "deprecated": false
  },
  {
    "name": "total-candidates",
    "type": "bool",
    "usage": "calculate the total candidate count on an idle crackstation (does not create a job)",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "truecrypt-keyfiles",
    "type": "string",
    "usage": "TrueCrypt keyfiles path or identifier",
    "default": "",
    "deprecated": false
  },
  {
    "name": "username",
    "type": "bool",
    "usage": "enable username handling",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "veracrypt-keyfiles",
    "type": "string",
    "usage": "VeraCrypt keyfiles path or identifier",
    "default": "",
    "deprecated": false
  },
  {
    "name": "veracrypt-pim-start",
    "type": "uint32",
    "usage": "VeraCrypt PIM start",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "veracrypt-pim-stop",
    "type": "uint32",
    "usage": "VeraCrypt PIM stop",
    "default": "0",
    "deprecated": false
  },
  {
    "name": "wordlist-autohex-disable",
    "type": "bool",
    "usage": "disable wordlist autohex",
    "default": "false",
    "deprecated": false
  },
  {
    "name": "workload-profile",
    "type": "string",
    "usage": "deprecated: accepted but ignored by Hashcat v7",
    "default": "",
    "deprecated": true
  }
] as const satisfies readonly CrackOptionDefinition[];

export type CrackOptionName = (typeof CRACK_OPTION_DEFINITIONS)[number]["name"];
