import assert from "node:assert/strict";
import { readdir, mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { stripVTControlCharacters } from "node:util";

import { _electron as electron, type ElectronApplication, type Page } from "playwright-core";

import { LocalDeploymentProcessManager } from "../main/local-deployment-process.js";
import type { SliverDesktopAPI } from "../shared/contracts.js";
import type { LocalDeploymentAPI } from "../shared/local-deployment-contracts.js";
import type { TextEditorAPI } from "../shared/text-editor-contracts.js";
import { attachCleanupFailure, cleanupOwnedApplication } from "./packaged-application-update-support.js";

const ENABLED = process.env["SLIVER_LOCAL_REAL_E2E"] === "1";
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const INSTALL_TIMEOUT_MS = 9 * 60_000;

test("installs an official Sliver release through the Local Electron UI on macOS", {
  timeout: 10 * 60_000,
  skip: process.platform !== "darwin" || !ENABLED
    ? "Set SLIVER_LOCAL_REAL_E2E=1 on macOS to download and run the official signed release"
    : false,
}, async () => {
  const repositoryRoot = resolve(import.meta.dirname, "../../..");
  const temporaryRoot = await mkdtemp(join(tmpdir(), "sliver-gui-local-live-e2e-"));
  const clientRoot = join(temporaryRoot, "client");
  const processRoot = join(clientRoot, "gui", "local-deployment", "v1");
  let application: ElectronApplication | undefined;
  let failure: unknown;

  try {
    await Promise.all(["saved", "managed", "user-data", "client"].map((name) =>
      mkdir(join(temporaryRoot, name))));
    const port = await freeLoopbackPort();
    application = await electron.launch({
      args: ["--enable-sandbox", join(repositoryRoot, ".e2e-dist/src/e2e/fake-main.js"),
        `--repository-root=${repositoryRoot}`,
        `--saved-config-directory=${join(temporaryRoot, "saved")}`,
        `--managed-config-directory=${join(temporaryRoot, "managed")}`,
        `--user-data-directory=${join(temporaryRoot, "user-data")}`,
        `--console-client-root-directory=${clientRoot}`],
      cwd: repositoryRoot, bypassCSP: false, chromiumSandbox: true,
    } as Parameters<typeof electron.launch>[0] & { chromiumSandbox: true });

    const workspace = await application.firstWindow();
    const opened = await workspace.evaluate(async () => {
      const api = (globalThis as unknown as { sliver: SliverDesktopAPI }).sliver;
      return api.openLocalDeploymentWindow();
    });
    assert.equal(opened.ok, true, opened.error ?? "Local Manager did not open");
    const manager = await surfacePage(application, "cloud-deployment");
    await manager.getByRole("heading", { name: "Local Manager", exact: true }).waitFor();
    await manager.getByRole("button", { name: "New Deployment", exact: true }).click();
    await manager.getByRole("textbox", { name: "Deployment Name" }).fill("Disposable live Sliver server");
    await manager.getByRole("textbox", { name: "Sliver Multiplayer Port" }).fill(String(port));
    await manager.getByRole("button", { name: "Review and check readiness" }).click();
    await manager.getByRole("button", { name: "Install Sliver Server" }).click();

    const details = manager.getByRole("region", { name: "Deployment details" });
    await details.waitFor();
    const progress = details.getByRole("progressbar", { name: "Disposable live Sliver server installation progress" });
    const output = details.getByRole("log", { name: "Deployment output" });
    await progress.waitFor();
    await output.waitFor();
    assert.equal(await output.getAttribute("contenteditable"), null);
    await waitForInstallation(details, progress, output);
    assert.equal(await progress.getAttribute("aria-valuenow"), "100");
    await output.waitFor({ state: "hidden" });
    assert.equal(await details.getByText(`0.0.0.0:${port}`, { exact: true }).isVisible(), true);
    assert.equal(await details.getByText(`127.0.0.1:${port}`, { exact: true }).isVisible(), true);
    const screenshot = process.env["SLIVER_LOCAL_REAL_E2E_SCREENSHOT"];
    if (screenshot) await details.screenshot({ path: screenshot, animations: "disabled" });
    await details.getByRole("button", { name: "View installation output" }).click();
    await output.waitFor();
    assert.match(await output.textContent() ?? "", /Checking the server RPC connection\./u);
    await details.getByRole("button", { name: "Hide terminal" }).click();
    await output.waitFor({ state: "hidden" });
    await details.getByRole("button", { name: "View server logs" }).click();
    const serverLogs = details.getByRole("log", { name: "Server logs" });
    await serverLogs.waitFor();
    assert.equal(await serverLogs.getAttribute("contenteditable"), null);
    assert.doesNotMatch(await serverLogs.textContent() ?? "", /Checking the server RPC connection\./u);
    const serverLogLine = await waitForServerLogLine(manager);
    const displayDeadline = Date.now() + 10_000;
    while (Date.now() < displayDeadline && !(await serverLogs.textContent() ?? "").includes(serverLogLine)) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    assert.ok((await serverLogs.textContent() ?? "").includes(serverLogLine),
      "the terminal must display a genuine line from the managed server log");
    await details.getByRole("button", { name: "Edit server config" }).click();
    const editor = await surfacePage(application, "text-editor");
    await editor.getByRole("heading", { name: "server.yaml", exact: true }).waitFor();
    const configDocument = await editor.evaluate(() =>
      (globalThis as typeof globalThis & { textEditor: TextEditorAPI }).textEditor.getDocument());
    if (!configDocument.ok) throw new Error("The live server config did not open in Monaco");
    assert.equal(configDocument.value.language, "yaml");
    assert.equal(configDocument.value.readOnly, false);
    assert.ok(configDocument.value.text.length > 0, "the real Sliver server must generate server.yaml");
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    const cleanupFailures: unknown[] = [];
    if (application) {
      await cleanupOwnedApplication(application, "live Local Deployment", 15_000)
        .catch((error) => cleanupFailures.push(error));
    }
    // The app stops app-scoped jobs on quit. Independently remove its exact
    // owned launchd records before deleting the disposable root, including
    // when a renderer assertion failed after the service started.
    const processManager = new LocalDeploymentProcessManager({ rootDirectory: processRoot });
    try {
      const recordNames = await readdir(join(processRoot, "local-deployment-processes", "records"))
        .catch((error: unknown) => {
          if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
          throw error;
        });
      for (const name of recordNames) {
        const id = name.endsWith(".json") ? name.slice(0, -5) : "";
        if (UUID_V4.test(id)) await processManager.remove(id);
      }
    } catch (error) {
      cleanupFailures.push(error);
    }
    if (cleanupFailures.length === 0) {
      await rm(temporaryRoot, { recursive: true, force: true })
        .catch((error) => cleanupFailures.push(error));
    }
    if (cleanupFailures.length > 0) {
      const cleanupError = new AggregateError(cleanupFailures,
        `Live Local Deployment cleanup failed; inspect ${temporaryRoot} before removing it`);
      if (failure) {
        attachCleanupFailure(failure, cleanupError);
        console.error(cleanupError);
      } else {
        throw cleanupError;
      }
    }
  }
});

async function surfacePage(application: ElectronApplication, surface: string): Promise<Page> {
  const url = `sliver://app/index.html?surface=${surface}`;
  const existing = application.windows().find((candidate) => !candidate.isClosed() && candidate.url() === url);
  if (existing) return existing;
  for (;;) {
    const page = await application.waitForEvent("window", { timeout: 10_000 });
    if (page.url() === url) return page;
  }
}

async function waitForInstallation(
  details: ReturnType<Page["getByRole"]>,
  progress: ReturnType<Page["getByRole"]>,
  output: ReturnType<Page["getByRole"]>,
): Promise<void> {
  const deadline = Date.now() + INSTALL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const errors = details.getByRole("alert");
    if (await errors.count() > 0) {
      throw new Error(`Live Local Deployment failed: ${await errors.first().textContent()}\n${await output.textContent()}`);
    }
    if (await progress.getAttribute("aria-valuenow") === "100" &&
        await details.getByText("Running", { exact: true }).count() > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Live Local Deployment timed out\n${await output.textContent()}`);
}

async function waitForServerLogLine(manager: Page): Promise<string> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const logs = await manager.evaluate(async () => {
      const api = (globalThis as unknown as { localDeployment: LocalDeploymentAPI }).localDeployment;
      const state = await api.snapshot();
      if (!state.ok) return state;
      const server = state.value.records.find((record) => record.kind === "server");
      if (!server) throw new Error("The live Local Deployment server is missing");
      return api.getServerLogs({ id: server.id });
    });
    if (!logs.ok) throw new Error(`Unable to read live server logs: ${logs.error}`);
    const line = stripVTControlCharacters(logs.value.text).split(/\r?\n/u)
      .find((candidate) => candidate.trim().length > 0);
    if (line) return line;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("The live Sliver server produced no runtime log lines");
}

async function freeLoopbackPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No loopback port assigned");
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return address.port;
}
