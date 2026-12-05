import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { _electron as electron, type ElectronApplication, type Page } from "playwright-core";

import type { TextEditorAPI } from "../shared/text-editor-contracts.js";
import {
  E2E_AWS_DEPLOYMENT_ID, E2E_AWS_DEPLOYMENT_NAME,
  E2E_AZURE_DEPLOYMENT_ID, E2E_AZURE_DEPLOYMENT_NAME,
} from "./cloud-deployment-fixture.js";
import { attachCleanupFailure, cleanupOwnedApplication } from "./packaged-application-update-support.js";

const repositoryRoot = resolve(import.meta.dirname, "../../..");
const modifier = process.platform === "darwin" ? "Meta" : "Control";

test("Cloud Manager shows each managed server's logs and edits its config in standalone Monaco", {
  timeout: 120_000,
}, async (context) => {
  const root = await mkdtemp(join(tmpdir(), "sliver-gui-cloud-server-e2e-"));
  let application: ElectronApplication | undefined;
  let failure: unknown;
  let previousClipboard: string | undefined;
  const rendererErrors: string[] = [];

  try {
    await Promise.all(["saved", "managed", "client", "user-data"].map((name) => mkdir(join(root, name))));
    application = await electron.launch({
      args: [
        "--enable-sandbox",
        ...(process.platform === "darwin" ? ["--password-store=basic", "--use-mock-keychain"] : []),
        join(repositoryRoot, ".e2e-dist/src/e2e/fake-main.js"),
        `--repository-root=${repositoryRoot}`,
        `--saved-config-directory=${join(root, "saved")}`,
        `--managed-config-directory=${join(root, "managed")}`,
        `--user-data-directory=${join(root, "user-data")}`,
        `--console-client-root-directory=${join(root, "client")}`,
      ],
      cwd: repositoryRoot,
      bypassCSP: false,
      chromiumSandbox: true,
    } as Parameters<typeof electron.launch>[0] & { chromiumSandbox: true });
    const ownedProcess = application.process();
    context.signal.addEventListener("abort", () => { ownedProcess.kill("SIGKILL"); }, { once: true });
    application.on("window", (page) => page.on("pageerror", (error) => rendererErrors.push(error.message)));
    previousClipboard = await application.evaluate(({ clipboard }) => clipboard.readText());

    const workspace = await application.firstWindow();
    const managerOpened = application.waitForEvent("window");
    await workspace.getByRole("dialog", { name: "Saved configurations" })
      .getByRole("button", { name: "Deploy", exact: true }).click();
    const manager = await managerOpened;
    manager.setDefaultTimeout(10_000);
    await manager.getByRole("heading", { name: "Cloud Manager", exact: true }).waitFor();
    assert.deepEqual(await manager.evaluate(() => {
      const browser = globalThis as typeof globalThis & { cloudDeployment?: object; sliver?: object; ipcRenderer?: object };
      return { isolatedBridge: Boolean(browser.cloudDeployment && Object.isFrozen(browser.cloudDeployment)),
        hasSliver: "sliver" in browser, hasIpcRenderer: "ipcRenderer" in browser };
    }), { isolatedBridge: true, hasSliver: false, hasIpcRenderer: false });

    for (const deployment of [
      { id: E2E_AWS_DEPLOYMENT_ID, name: E2E_AWS_DEPLOYMENT_NAME, region: "Instance details content", metadata: "Instance ID", next: "multiplayer: false\n" },
      { id: E2E_AZURE_DEPLOYMENT_ID, name: E2E_AZURE_DEPLOYMENT_NAME, region: "Virtual machine details content", metadata: "Virtual machine metadata", next: "multiplayer: false\n" },
    ] as const) {
      assert.equal(await manager.getByRole("button", { name: `Software for ${deployment.name}` }).count(), 0);
      await manager.getByRole("button", { name: `Details for ${deployment.name}` }).click();
      const details = manager.getByRole("region", { name: deployment.region });
      const detailTabs = manager.getByRole("tablist", { name: "Server detail sections" });
      assert.deepEqual((await detailTabs.getByRole("tab").allTextContents()).map((label) => label.trim()),
        ["Information", "Software", "Firewall"]);
      assert.equal(await detailTabs.getByRole("tab", { name: "Information" }).getAttribute("aria-selected"), "true");
      const metadata = await details.getByText(deployment.metadata, { exact: true }).first().boundingBox();
      const access = await details.getByRole("heading", { name: "Server access" }).boundingBox();
      assert.ok(metadata && access && metadata.y < access.y, "instance metadata must precede server access");
      const actions = details.getByRole("group", { name: "Server actions" });
      await actions.getByRole("button", { name: "View server logs" }).click();
      const logs = details.getByRole("log", { name: "Server logs" });
      await logs.getByText(`Managed ${deployment.id} server log ready`).waitFor();
      assert.equal(await logs.getAttribute("contenteditable"), null, "server logs must be read-only");
      assert.equal(await logs.getByRole("textbox").count(), 0, "server logs must not contain a command input");
      await actions.getByRole("button", { name: "Hide terminal" }).click();
      await logs.waitFor({ state: "hidden" });

      const editorOpened: Promise<Page> = application.waitForEvent("window");
      await actions.getByRole("button", { name: "Edit server config" }).click();
      const editor: Page = await editorOpened;
      editor.setDefaultTimeout(10_000);
      await editor.getByRole("heading", { name: "server.yaml", exact: true }).waitFor();
      await editor.locator(".monaco-editor").waitFor();
      assert.equal(new URL(editor.url()).searchParams.get("surface"), "text-editor");
      assert.equal(await editor.getByRole("button", { name: "Save As…" }).count(), 0,
        "a managed config must not offer local Save As");
      assert.equal(await editor.getByRole("button", { name: "Open…" }).count(), 0,
        "a managed config must not expose local file selection");
      const original = await editorDocument(editor);
      assert.equal(original.text, "multiplayer: true\n");
      assert.equal(original.language, "yaml");
      assert.equal(original.remote, true);
      assert.equal(original.readOnly, false);
      assert.equal(JSON.stringify(original).includes(deployment.id), false,
        "the editor renderer receives no deployment ID or remote path");
      assert.deepEqual(await editor.evaluate(() => {
        const browser = globalThis as typeof globalThis & { sliver?: object; cloudDeployment?: object; ipcRenderer?: object };
        return { hasSliver: "sliver" in browser, hasCloudBridge: "cloudDeployment" in browser,
          hasIpcRenderer: "ipcRenderer" in browser };
      }), { hasSliver: false, hasCloudBridge: false, hasIpcRenderer: false });

      await application.evaluate(({ clipboard }, text) => clipboard.writeText(text), deployment.next);
      await editor.getByRole("textbox", { name: "Document text" }).focus();
      await editor.keyboard.press(`${modifier}+A`);
      await editor.keyboard.press(`${modifier}+V`);
      await editor.getByText("Unsaved changes", { exact: true }).waitFor();
      await editor.getByRole("button", { name: "Save", exact: true }).click();
      await editor.getByText("Saved", { exact: true }).waitFor();
      await editor.close();

      // Reopen through the visible action to prove the selected fixture's saved content is loaded.
      const reopened: Promise<Page> = application.waitForEvent("window");
      await actions.getByRole("button", { name: "Edit server config" }).click();
      const savedEditor: Page = await reopened;
      await savedEditor.getByRole("heading", { name: "server.yaml", exact: true }).waitFor();
      assert.equal((await editorDocument(savedEditor)).text, deployment.next);
      await savedEditor.close();
      await manager.getByRole("button", { name: "Back to managed servers" }).click();
    }

    assert.equal(await application.evaluate(() => globalThis.__SLIVER_GUI_E2E_STATE__.configFactoryCalls), 0,
      "cloud server tools must not start an operator RPC connection");
    assert.deepEqual(rendererErrors, []);
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    const cleanupFailures: unknown[] = [];
    if (application && previousClipboard !== undefined) {
      await application.evaluate(({ clipboard }, text) => clipboard.writeText(text), previousClipboard)
        .catch((error) => cleanupFailures.push(error));
    }
    if (application) await cleanupOwnedApplication(application, "cloud managed server", 5_000)
      .catch((error) => cleanupFailures.push(error));
    await rm(root, { recursive: true, force: true }).catch((error) => cleanupFailures.push(error));
    if (cleanupFailures.length > 0) {
      const cleanupError = new AggregateError(cleanupFailures, "Cloud managed server E2E cleanup failed");
      if (failure) attachCleanupFailure(failure, cleanupError);
      else throw cleanupError;
    }
  }
});

async function editorDocument(page: Page) {
  const result = await page.evaluate(() =>
    (globalThis as typeof globalThis & { textEditor: TextEditorAPI }).textEditor.getDocument());
  if (!result.ok) throw new Error("The managed server config did not open in Monaco");
  return result.value;
}
