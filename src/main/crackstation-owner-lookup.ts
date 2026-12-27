import { execFile } from "node:child_process";
import { promisify } from "node:util";

export const CRACKSTATION_OWNER_LOOKUP_OUTPUT_LIMIT = 4096;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu;
const OPERATOR = /^[A-Za-z0-9_.-]{1,100}$/u;
const execFileAsync = promisify(execFile);

// Only the dialect is interpreted from the server's generated YAML. Reject
// aliases, duplicate keys, and unfamiliar syntax rather than guessing SQLite.
// No database credentials are returned or included in diagnostic messages.
const PYTHON_LOOKUP = String.raw`
import json, os, re, sqlite3, stat, sys
from pathlib import Path

def fail(message):
    print(message, file=sys.stderr)
    sys.exit(1)

def read_config(path):
    info = os.lstat(path)
    if not stat.S_ISREG(info.st_mode) or info.st_size > 65536:
        fail("The server database configuration is not a bounded regular file")
    with open(path, "r", encoding="utf-8") as source:
        value = source.read(65537)
    if len(value) > 65536:
        fail("The server database configuration exceeds its size limit")
    return value

try:
    root, host = sys.argv[1:3]
    yaml_path = os.path.join(root, "configs", "database.yaml")
    json_path = os.path.join(root, "configs", "database.json")
    dialect = "sqlite3"
    if os.path.lexists(yaml_path):
        config = read_config(yaml_path)
        for line in config.splitlines():
            if line and not line[0].isspace() and not line.startswith("#") and line not in ("---", "..."):
                if re.match(r"^(?:dialect|database|username|password|host|port|params|pragmas|max_idle_conns|max_open_conns|log_level)[ \t]*:", line) is None:
                    fail("Could not determine the server database dialect")
        entries = re.findall(r"^dialect[ \t]*:[ \t]*(.*)$", config, re.MULTILINE)
        if len(entries) != 1:
            fail("Could not determine the server database dialect")
        match = re.fullmatch(r"(?:([A-Za-z0-9]+)|'([A-Za-z0-9]+)'|\"([A-Za-z0-9]+)\")(?:[ \t]+#.*)?[ \t]*", entries[0].rstrip("\r"))
        if match is None:
            fail("Could not determine the server database dialect")
        dialect = next(part for part in match.groups() if part is not None)
    elif os.path.lexists(json_path):
        config = json.loads(read_config(json_path))
        dialect = config.get("dialect") if isinstance(config, dict) else None
    if dialect not in ("sqlite3", "postgresql", "mysql"):
        fail("Could not determine the server database dialect")
    if dialect != "sqlite3":
        fail("Automatic crackstation identity recovery currently requires a SQLite server database")
    database = os.path.join(root, "sliver.db")
    if not stat.S_ISREG(os.lstat(database).st_mode):
        fail("The server database is not a regular file")
    connection = sqlite3.connect(Path(database).as_uri() + "?mode=ro", uri=True, timeout=5)
    connection.execute("PRAGMA query_only = ON")
    connection.execute("PRAGMA trusted_schema = OFF")
    rows = connection.execute("SELECT CASE WHEN length(operator_name) > 100 THEN '!invalid' ELSE operator_name END FROM crackstations WHERE id = ? COLLATE NOCASE LIMIT 2", (host,)).fetchall()
    connection.close()
    if len(rows) > 1:
        fail("The server returned ambiguous crackstation ownership")
    owner = rows[0][0] if rows else None
    if owner == "":
        owner = None
    if owner is not None and (not isinstance(owner, str) or re.fullmatch(r"[A-Za-z0-9_.-]{1,100}", owner) is None):
        fail("The server returned an invalid crackstation owner")
    print(json.dumps({"operatorName": owner}, separators=(",", ":")))
except Exception:
    fail("Could not read the server crackstation owner")
`;

/** A fixed, read-only lookup suitable for a pinned SSH connection or local sh. */
export function buildCrackstationOwnerLookupCommand(serverRoot: string, hostUUID: string): string {
  if (!serverRoot.startsWith("/") || serverRoot.length > 4096 ||
    /[\u0000-\u001f\u007f]/u.test(serverRoot) || serverRoot.split("/").includes("..")) {
    throw new Error("Invalid Sliver server root directory");
  }
  if (!UUID.test(hostUUID) || /^0{8}-0{4}-0{4}-0{4}-0{12}$/u.test(hostUUID)) {
    throw new Error("Invalid crackstation host UUID");
  }
  const python = `exec(bytes.fromhex("${Buffer.from(PYTHON_LOOKUP).toString("hex")}"))`;
  // A CLI fallback keeps macOS/servers with sqlite3 but no Python supported.
  // YAML is deliberately restricted to the scalar emitted by Sliver. JSON is
  // parsed by SQLite's JSON support; errors are never treated as no owner.
  const yamlDialect = String.raw`BEGIN { count=0; invalid=0 } /^[^ \t#\r]/ { if ($0 !~ /^(dialect|database|username|password|host|port|params|pragmas|max_idle_conns|max_open_conns|log_level)[ \t]*:/ && $0 !~ /^(---|\.\.\.)\r?$/) invalid=1; } /^dialect[ \t]*:/ { count++; value=$0; sub(/^dialect[ \t]*:[ \t]*/, "", value); sub(/[ \t]+#.*/, "", value); gsub(/[ \t\r]+$/, "", value); if (value ~ /^"[A-Za-z0-9]+"$/ || value ~ /^\047[A-Za-z0-9]+\047$/) value=substr(value,2,length(value)-2); } END { if(invalid || count != 1 || value !~ /^[A-Za-z0-9]+$/) exit 1; print value; }`;
  const script = [
    "set -eu",
    "root=$1; host=$2",
    `if command -v python3 >/dev/null 2>&1; then exec python3 -I -c ${quote(python)} "$root" "$host"; fi`,
    "fail() { printf '%s\\n' \"$1\" >&2; exit 1; }",
    "command -v sqlite3 >/dev/null 2>&1 || fail 'Crackstation identity recovery requires python3 or sqlite3 on the server'",
    "dialect=sqlite3; config=\"$root/configs/database.yaml\"",
    `if [ -e "$config" ] || [ -L "$config" ]; then [ -f "$config" ] && [ ! -L "$config" ] && [ "$(wc -c < "$config")" -le 65536 ] || fail 'Invalid server database configuration'; dialect=$(awk ${quote(yamlDialect)} "$config") || fail 'Could not determine the server database dialect'; elif [ -e "$root/configs/database.json" ] || [ -L "$root/configs/database.json" ]; then config="$root/configs/database.json"; [ -f "$config" ] && [ ! -L "$config" ] && [ "$(wc -c < "$config")" -le 65536 ] || fail 'Invalid server database configuration'; config_sql=$(printf '%s' "$config" | sed "s/'/''/g"); dialect=$(sqlite3 -batch :memory: "SELECT CASE WHEN (SELECT count(*) FROM json_each(CAST(readfile('$config_sql') AS TEXT)) WHERE key = 'dialect') = 1 THEN json_extract(CAST(readfile('$config_sql') AS TEXT), '$.dialect') ELSE '' END;" 2>/dev/null) || fail 'Could not determine the server database dialect'; fi`,
    "case \"$dialect\" in sqlite3) ;; postgresql|mysql) fail 'Automatic crackstation identity recovery currently requires a SQLite server database' ;; *) fail 'Could not determine the server database dialect' ;; esac",
    "database=\"$root/sliver.db\"; [ -f \"$database\" ] && [ ! -L \"$database\" ] || fail 'The server database is not a regular file'",
    `owner=$(sqlite3 -batch -readonly -cmd '.timeout 5000' "$database" "PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; SELECT CASE WHEN count(*) > 1 THEN '!ambiguous' WHEN max(length(operator_name)) > 100 OR max(CASE WHEN operator_name IS NOT NULL AND (typeof(operator_name) != 'text' OR operator_name GLOB '*[^A-Za-z0-9_.-]*') THEN 1 ELSE 0 END) = 1 THEN '!invalid' ELSE coalesce(max(operator_name), '') END FROM crackstations WHERE id = '$host' COLLATE NOCASE;" 2>/dev/null) || fail 'Could not read the server crackstation owner'`,
    "case \"$owner\" in *[!A-Za-z0-9_.-]*) fail 'The server returned an invalid crackstation owner' ;; esac",
    "[ \"${#owner}\" -le 100 ] || fail 'The server returned an invalid crackstation owner'",
    "if [ -z \"$owner\" ]; then printf '%s\\n' '{\"operatorName\":null}'; else printf '{\"operatorName\":\"%s\"}\\n' \"$owner\"; fi",
  ].join("; ");
  return ["sh", "-c", script, "sh", serverRoot, hostUUID.toLowerCase()].map(quote).join(" ");
}

export function parseCrackstationOwnerLookupOutput(output: Buffer | string): string | null {
  if (Buffer.byteLength(output) > CRACKSTATION_OWNER_LOOKUP_OUTPUT_LIMIT) {
    throw new Error("The server crackstation identity response exceeded its size limit");
  }
  let value: unknown;
  try { value = JSON.parse(output.toString()); }
  catch { throw new Error("The server returned an invalid crackstation identity response"); }
  if (!value || typeof value !== "object" || Array.isArray(value) ||
    Object.keys(value).length !== 1 || !("operatorName" in value) ||
    (value.operatorName !== null && (typeof value.operatorName !== "string" || !OPERATOR.test(value.operatorName)))) {
    throw new Error("The server returned an invalid crackstation identity response");
  }
  return value.operatorName;
}

export async function lookupLocalCrackstationOwner(serverRoot: string, hostUUID: string): Promise<string | null> {
  const command = buildCrackstationOwnerLookupCommand(serverRoot, hostUUID);
  try {
    const { stdout } = await execFileAsync("/bin/sh", ["-c", command], {
      timeout: 15_000, maxBuffer: CRACKSTATION_OWNER_LOOKUP_OUTPUT_LIMIT, encoding: "utf8",
    });
    return parseCrackstationOwnerLookupOutput(stdout);
  } catch {
    throw new Error("Could not recover the local crackstation identity from the server database; automatic recovery requires SQLite and python3 or sqlite3");
  }
}

function quote(value: string): string {
  return `'${value.replace(/'/gu, `'\\''`)}'`;
}
