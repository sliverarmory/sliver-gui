import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const execute = promisify(execFile);
const baseline = JSON.parse(await readFile(new URL("../protocol/sliver-baseline.json", import.meta.url), "utf8"));

for (const failure of ["none", "clone", "dump", "check"]) {
  test(`parity generation removes its staged checkout and cache after ${failure === "none" ? "success" : `${failure} failure`}`, async () => {
    const root = await mkdtemp(join(tmpdir(), "parity-cleanup-test-"));
    try {
      await Promise.all(["scripts", "protocol", "tools/parity-dump", "docs", "temporary"].map((name) => mkdir(join(root, name), { recursive: true })));
      await copyFile(new URL("parity-generate.mjs", import.meta.url), join(root, "scripts/parity-generate.mjs"));
      await writeFile(join(root, "protocol/sliver-baseline.json"), JSON.stringify(baseline));
      await writeFile(join(root, "tools/parity-dump/main.go"), "fixture");
      const preload = join(root, "commands.mjs");
      await writeFile(preload, `
        import childProcess from "node:child_process";
        import { mkdirSync, writeFileSync } from "node:fs";
        import { join } from "node:path";
        import { syncBuiltinESMExports } from "node:module";
        const baseline = ${JSON.stringify(baseline)};
        childProcess.execFileSync = (command, args, options) => {
          if (command === "git") {
            if (args[0] === "rev-parse") return args[1] === "HEAD" ? baseline.commit : baseline.tree;
            if (args[0] === "status") return "";
            if (args[0] === "clone") {
              mkdirSync(args.at(-1));
              if (process.env.PARITY_TEST_FAILURE === "clone") throw new Error("fixture clone failure");
            }
            return "";
          }
          if (command !== "go") throw new Error("Unexpected external command " + command);
          if (args[0] === "version") return "go version go" + baseline.toolchain.go + " test/test";
          mkdirSync(options.env.GOCACHE, { recursive: true });
          writeFileSync(join(options.env.GOCACHE, "cache-entry"), "fixture");
          if (process.env.PARITY_TEST_FAILURE === "dump") throw new Error("fixture dump failure");
          const commands = options.env.SLIVER_CLIENT_ROOT_DIR.endsWith("client-dynamic")
            ? ["parity-alias", "parity-extension"].map(name => ({
              surface: "implant", path: [name], use: name, aliases: [], short: name, hidden: false,
              source: { file: "fixture.go", line: 1, symbol: name },
              restrictions: { targetModes: ["session"], targetOperatingSystems: ["windows"], transports: ["any"] },
              options: [], annotations: {}, restrictionEvidence: {}, fingerprint: name,
            })) : [];
          return JSON.stringify({ commands });
        };
        syncBuiltinESMExports();
      `);
      const execution = execute(process.execPath, ["--import", preload, join(root, "scripts/parity-generate.mjs"),
        "--source", root, "--bootstrap-annotations", ...(failure === "check" ? ["--check"] : [])], {
        env: { ...process.env, TMPDIR: join(root, "temporary"), TMP: join(root, "temporary"), TEMP: join(root, "temporary"), PARITY_TEST_FAILURE: failure },
      });
      if (failure === "none") {
        const { stdout } = await execution;
        assert.match(stdout, /static command nodes; dynamic fixture audit passed/u);
        const generated = JSON.parse(await readFile(join(root, "docs/operator-parity.generated.json"), "utf8"));
        assert.equal(generated.commands.length, 8);
        const chat = generated.commands.find((entry) => entry.id === "root.chat");
        assert.equal(chat.source.file, "client/cli/chat.go");
        assert.equal(chat.source.line, 21);
        assert.deepEqual(chat.options.map((entry) => entry.name), ["timeout", "config", "enable-wg", "disable-wg"]);
        assert.deepEqual(chat.restrictions.transports, ["mtls", "wireguard"]);
      } else {
        await assert.rejects(execution, failure === "check" ? /generated parity inventory drifted/u : new RegExp(`fixture ${failure} failure`, "u"));
      }
      assert.deepEqual(await readdir(join(root, "temporary")), []);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}
