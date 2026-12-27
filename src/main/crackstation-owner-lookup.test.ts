import { execFile, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterEach, describe, expect, it } from "vitest";

import {
  buildCrackstationOwnerLookupCommand,
  lookupLocalCrackstationOwner,
  parseCrackstationOwnerLookupOutput,
} from "./crackstation-owner-lookup.js";

const execFileAsync = promisify(execFile);
const HOST = "12345678-1234-1234-1234-123456789abc";
const temporary: string[] = [];
const canRunLookup = process.platform !== "win32" && spawnSync("python3", ["-I", "-c", "import sqlite3"]).status === 0;
const canRunSqliteCLI = canRunLookup && spawnSync("sqlite3", ["--version"]).status === 0;
const lookupIt = it.skipIf(!canRunLookup);
afterEach(async () => { await Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true }))); });

async function fixture(owner: string | null = "sliverguicrackstationoriginal") {
  const base = await mkdtemp(join(tmpdir(), "sliver-owner-test-"));
  temporary.push(base);
  const root = join(base, "root's $(not-a-command)");
  await mkdir(join(root, "configs"), { recursive: true });
  await writeFile(join(root, "configs/database.yaml"), "dialect: sqlite3\npassword: private-sentinel\n");
  await execFileAsync("python3", ["-I", "-c", [
    "import sqlite3, sys",
    "connection=sqlite3.connect(sys.argv[1])",
    "connection.execute('CREATE TABLE crackstations (id TEXT PRIMARY KEY, operator_name TEXT)')",
    "connection.execute('INSERT INTO crackstations VALUES (?, ?)', (sys.argv[2], sys.argv[3])) if len(sys.argv) > 3 else None",
    "connection.commit()",
    "connection.close()",
  ].join("\n"), join(root, "sliver.db"), HOST, ...(owner === null ? [] : [owner])]);
  return { base, root };
}

async function run(root: string, host = HOST, path?: string) {
  return execFileAsync("/bin/sh", ["-c", buildCrackstationOwnerLookupCommand(root, host)], {
    timeout: 10_000, maxBuffer: 4096, ...(path ? { env: { ...process.env, PATH: path } } : {}),
  });
}

describe("crackstation owner lookup", () => {
  lookupIt("reads an offline owner without benchmark records and does not change the database", async () => {
    const { root } = await fixture();
    const before = await readFile(join(root, "sliver.db"));
    expect(await lookupLocalCrackstationOwner(root, HOST.toUpperCase())).toBe("sliverguicrackstationoriginal");
    expect(await readFile(join(root, "sliver.db"))).toEqual(before);
    expect(buildCrackstationOwnerLookupCommand(root, HOST)).not.toMatch(/[\r\n]/u);
  });

  lookupIt("distinguishes no persisted owner from a lookup failure", async () => {
    const { root } = await fixture(null);
    expect(parseCrackstationOwnerLookupOutput((await run(root)).stdout)).toBeNull();
    await rm(join(root, "sliver.db"));
    await expect(run(root)).rejects.toThrow();
  });

  lookupIt.each(["postgresql", "mysql"])("rejects %s without leaking database credentials", async (dialect) => {
    const { root } = await fixture();
    await writeFile(join(root, "configs/database.yaml"), `dialect: ${dialect}\npassword: private-sentinel\n`);
    try { await run(root); throw new Error("unexpected success"); }
    catch (error) {
      const stderr = (error as { stderr: string }).stderr;
      expect(stderr).toContain("requires a SQLite");
      expect(stderr).not.toContain("private-sentinel");
    }
  });

  lookupIt("honors YAML precedence over legacy JSON and rejects ambiguous dialects", async () => {
    const { root } = await fixture();
    await writeFile(join(root, "configs/database.json"), JSON.stringify({ dialect: "postgresql" }));
    expect(parseCrackstationOwnerLookupOutput((await run(root)).stdout)).toBe("sliverguicrackstationoriginal");
    await writeFile(join(root, "configs/database.yaml"), "dialect: sqlite3\ndialect: postgresql\n");
    await expect(run(root)).rejects.toThrow();
  });

  lookupIt.each([
    'dialect: sqlite3\n"dialect": postgresql\n',
    'dialect: sqlite3#not-a-comment\n',
    'defaults: &defaults {dialect: postgresql}\n<<: *defaults\ndialect: sqlite3\n',
  ])("fails closed on unsupported YAML syntax", async (configuration) => {
    const { root } = await fixture();
    await writeFile(join(root, "configs/database.yaml"), configuration);
    await expect(run(root)).rejects.toThrow();
  });

  lookupIt("reads legacy JSON and rejects malformed configuration", async () => {
    const { root } = await fixture();
    await rm(join(root, "configs/database.yaml"));
    await writeFile(join(root, "configs/database.json"), JSON.stringify({ dialect: "sqlite3" }));
    expect(parseCrackstationOwnerLookupOutput((await run(root)).stdout)).toBe("sliverguicrackstationoriginal");
    await writeFile(join(root, "configs/database.json"), "not-json-private-sentinel");
    await expect(run(root)).rejects.toThrow();
  });

  it.skipIf(!canRunSqliteCLI)("supports the sqlite3 CLI fallback when Python is unavailable", async () => {
    const { root, base } = await fixture();
    const path = join(base, "bin");
    await mkdir(path);
    for (const binary of ["sh", "sqlite3", "awk", "sed", "wc"]) {
      const { stdout } = await execFileAsync("/bin/sh", ["-c", `command -v ${binary}`]);
      await symlink(stdout.trim(), join(path, binary));
    }
    expect(parseCrackstationOwnerLookupOutput((await run(root, HOST, path)).stdout)).toBe("sliverguicrackstationoriginal");
    await rm(join(root, "configs/database.yaml"));
    await writeFile(join(root, "configs/database.json"), JSON.stringify({ dialect: "sqlite3" }));
    expect(parseCrackstationOwnerLookupOutput((await run(root, HOST, path)).stdout)).toBe("sliverguicrackstationoriginal");
    await writeFile(join(root, "configs/database.json"), '{"dialect":"sqlite3","dialect":"postgresql"}');
    await expect(run(root, HOST, path)).rejects.toThrow();
    await writeFile(join(root, "configs/database.json"), JSON.stringify({ dialect: "sqlite3" }));
    await execFileAsync("python3", ["-I", "-c", "import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.execute('UPDATE crackstations SET operator_name = ?', ('owner\\n',)); c.commit(); c.close()", join(root, "sliver.db")]);
    await expect(run(root, HOST, path)).rejects.toThrow();
  });

  lookupIt("rejects invalid persisted identities and symlinked databases", async () => {
    const { root, base } = await fixture("owner\nother");
    await expect(run(root)).rejects.toThrow();
    await rm(join(root, "sliver.db"));
    await writeFile(join(base, "elsewhere"), "sentinel");
    await symlink(join(base, "elsewhere"), join(root, "sliver.db"));
    await expect(run(root)).rejects.toThrow();
  });

  it("validates shell inputs and bounded JSON responses", () => {
    expect(() => buildCrackstationOwnerLookupCommand("/root", `${HOST}'; touch /tmp/unwanted; '`)).toThrow("UUID");
    expect(() => buildCrackstationOwnerLookupCommand("/root/../elsewhere", HOST)).toThrow("root");
    expect(() => buildCrackstationOwnerLookupCommand("/root\nother", HOST)).toThrow("root");
    for (const output of ["", "null", "[]", '{}', '{"operatorName":""}', '{"operatorName":"owner","extra":true}', '{"operatorName":"owner;cmd"}', " ".repeat(4097)]) {
      expect(() => parseCrackstationOwnerLookupOutput(output)).toThrow();
    }
    expect(parseCrackstationOwnerLookupOutput(Buffer.from('{"operatorName":"valid-owner"}\n'))).toBe("valid-owner");
  });
});
