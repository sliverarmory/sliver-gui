import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { checkElectronTestEnvironment } from "./checkElectronTestEnvironment.mjs";

test("rejects macOS desktop tests inside the Codex seatbelt sandbox before Electron launches", () => {
  assert.throws(() => checkElectronTestEnvironment({
    platform: "darwin",
    environment: { CODEX_SANDBOX: "seatbelt" },
  }), /macOS desktop access.*Codex seatbelt.*before the tests start.*Keep Electron's Chromium sandbox enabled/u);
});

test("allows macOS desktop access and other platform test environments", () => {
  for (const [platform, environment] of [
    ["darwin", {}],
    ["darwin", { CI: "true" }],
    ["linux", { CODEX_SANDBOX: "linux-sandbox" }],
    ["win32", { CI: "true" }],
  ]) {
    assert.doesNotThrow(() => checkElectronTestEnvironment({ platform, environment }));
  }
});

test("CLI exits with an actionable diagnostic for the blocked environment", { skip: process.platform !== "darwin" }, () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("./checkElectronTestEnvironment.mjs", import.meta.url))], {
    env: { ...process.env, CODEX_SANDBOX: "seatbelt" },
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Rerun with desktop access or from a normal terminal/u);
  assert.doesNotMatch(result.stderr, /at file:|node_modules/u);
});
