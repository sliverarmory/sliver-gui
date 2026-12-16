import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { _electron as electron, type CDPSession, type ElectronApplication, type Page } from "playwright-core";

import type { SliverDesktopAPI } from "../shared/contracts.js";
import { attachCleanupFailure, cleanupOwnedApplication } from "./packaged-application-update-support.js";

const repositoryRoot = resolve(import.meta.dirname, "../../..");

interface StyleTraceEvent {
  readonly name?: string;
  readonly args?: { readonly elementCount?: number; readonly beginData?: { readonly frame?: string }; readonly data?: { readonly elementCount?: number } };
}

for (const style of ["eva", "classic"] as const) {
  test(`${style} zoom, sidebar, and Files hover restyle local subtrees instead of the whole document`, { timeout: 60_000 }, async (context) => {
    const root = await mkdtemp(join(tmpdir(), "sliver-gui-style-invalidation-"));
    const artifactDirectory = join(repositoryRoot, "artifacts", "ui-style-invalidation");
    let application: ElectronApplication | undefined;
    let testFailure: unknown;
    let devtools: CDPSession | undefined;
    try {
      await Promise.all(["saved", "managed", "client", "user-data"].map((name) => mkdir(join(root, name))));
      await mkdir(artifactDirectory, { recursive: true });
      await writeFile(join(root, "client", "armories.json"), "[]", { mode: 0o600 });
      await writeFile(join(root, "saved", "style-invalidation.cfg"), JSON.stringify({
        operator: "style-invalidation-fixture", lhost: "127.0.0.1", lport: 31337,
        ca_certificate: "FAKE_CA_M0_DO_NOT_RENDER", certificate: "FAKE_CERT_M0_DO_NOT_RENDER",
        private_key: "FAKE_PRIVATE_KEY_M0_DO_NOT_RENDER", token: "FAKE_TOKEN_M0_DO_NOT_RENDER",
      }), { mode: 0o600 });
      // fake-main loads the production renderer and injects only an in-process
      // synthetic backend. This journey starts no target or remote connection.
      application = await electron.launch({
        args: [
          "--enable-sandbox",
          ...(process.platform === "darwin" ? ["--password-store=basic", "--use-mock-keychain"] : []),
          join(repositoryRoot, ".e2e-dist/src/e2e/fake-main.js"),
          `--repository-root=${repositoryRoot}`,
          `--saved-config-directory=${join(root, "saved")}`,
          `--managed-config-directory=${join(root, "managed")}`,
          `--console-client-root-directory=${join(root, "client")}`,
          `--user-data-directory=${join(root, "user-data")}`,
          "--performance-target-count=25", "--files-layout-fixture", "--preferred-system-languages=en",
        ],
        cwd: repositoryRoot,
        env: { ...process.env, SLIVER_GUI_E2E_INTERFACE_STYLE: style },
        bypassCSP: false,
        timeout: 20_000,
      });
      const ownedProcess = application.process();
      context.signal.addEventListener("abort", () => { ownedProcess.kill("SIGKILL"); }, { once: true });
      const page = await application.firstWindow();
      page.setDefaultTimeout(10_000);
      const rendererErrors: string[] = [];
      page.on("pageerror", (error) => rendererErrors.push(error.message));
      const native = await application.browserWindow(page);
      await native.evaluate((window) => { window.setSize(1440, 950); window.show(); window.focus(); });
      await page.bringToFront();
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.getByRole("dialog", { name: "Saved configurations" }).getByRole("button", { name: "Connect", exact: true }).click();
      await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
      await page.waitForFunction(async () => {
        const api = (globalThis as unknown as { sliver: SliverDesktopAPI }).sliver;
        const snapshot = await api.getSnapshot();
        return snapshot.domains.sessions.status === "ready" && snapshot.domains.sessions.items.length === 25
          && snapshot.domains.beacons.status === "ready" && snapshot.domains.beacons.items.length === 25
          && snapshot.domains.jobs.status === "ready" && snapshot.domains.operators.status === "ready";
      });
      await page.locator('[data-testid="topology-graph"][aria-busy="false"]').waitFor();
      await page.getByTestId("topology-node").first().waitFor();
      await page.evaluate("document.fonts.ready");
      const zoomIn = page.getByRole("button", { name: "Zoom in", exact: true });
      const zoomOut = page.getByRole("button", { name: "Zoom out", exact: true });
      await zoomIn.hover();
      await settleRendering(page);
      const elementCount = await page.locator("*").count();
      assert.ok(elementCount > 1_000, "The fixture must exercise a substantial rendered document");
      const initialTransform = await page.locator(".react-flow__viewport").getAttribute("style");

      devtools = await page.context().newCDPSession(page);
      const completed = new Promise<string>((accept, reject) => {
        devtools!.once("Tracing.tracingComplete", (event) => event.stream
          ? accept(event.stream) : reject(new Error("Chromium did not return the style trace stream")));
      });
      await devtools.send("Tracing.start", {
        categories: "devtools.timeline", transferMode: "ReturnAsStream", streamFormat: "json",
      });
      await zoomIn.click();
      await settleRendering(page);
      await zoomOut.click();
      await settleRendering(page);
      await zoomIn.focus();
      await zoomIn.press("Space");
      await settleRendering(page);
      assert.equal(await zoomIn.evaluate((button) => button === button.ownerDocument.activeElement), true,
        "Keyboard zoom must keep focus on its trigger");
      assert.notEqual(await page.locator(".react-flow__viewport").getAttribute("style"), initialTransform,
        "Pointer and keyboard zoom must still change the viewport");

      const sidebar = page.locator("aside.sidebar.app-sidebar");
      const sidebarToggle = page.locator(".window-navigation__button[aria-expanded]");
      assert.equal(await page.locator(".app-shell").getAttribute("data-state"), null,
        "The provider must not broadcast an unused layout state to every descendant");
      assert.equal(await sidebar.getAttribute("data-state"), "expanded");
      const expandedWidth = (await sidebar.boundingBox())!.width;
      await sidebarToggle.click();
      await page.locator('aside.sidebar.app-sidebar[data-state="collapsed"]').waitFor();
      await sidebar.evaluate(async (element) => { await Promise.all(element.getAnimations().map((animation: { finished: Promise<unknown> }) => animation.finished)); });
      await settleRendering(page);
      assert.equal(await sidebarToggle.getAttribute("aria-expanded"), "false");
      assert.ok((await sidebar.boundingBox())!.width < expandedWidth, "Pointer collapse must shrink the actual sidebar");
      await sidebarToggle.focus();
      await sidebarToggle.press("Space");
      await page.locator('aside.sidebar.app-sidebar[data-state="expanded"]').waitFor();
      await sidebar.evaluate(async (element) => { await Promise.all(element.getAnimations().map((animation: { finished: Promise<unknown> }) => animation.finished)); });
      await settleRendering(page);
      assert.equal(await sidebarToggle.getAttribute("aria-expanded"), "true");
      assert.equal(await sidebarToggle.evaluate((button) => button === button.ownerDocument.activeElement), true,
        "Keyboard expansion must keep focus on its trigger");
      assert.ok(Math.abs((await sidebar.boundingBox())!.width - expandedWidth) < 1,
        "Keyboard expansion must restore the actual sidebar width");
      assert.equal(await page.locator(".app-shell").getAttribute("data-state"), null);
      await devtools.send("Tracing.end");
      const stream = await completed;
      const trace = await readTrace(devtools, stream);
      await devtools.detach();
      devtools = undefined;
      await writeFile(join(artifactDirectory, `${style}.trace.json`), trace);
      const events = (JSON.parse(trace) as { traceEvents: StyleTraceEvent[] }).traceEvents;
      const counts = events.filter((event) => event.name === "UpdateLayoutTree")
        .map((event) => event.args?.elementCount ?? event.args?.data?.elementCount)
        .filter((count): count is number => typeof count === "number");
      assert.ok(counts.length > 0, "Chromium must report style recalculation element counts");
      const largest = Math.max(...counts);
      context.diagnostic(JSON.stringify({ style, documentElements: elementCount, largestStyleRecalculation: largest }));
      // Gate the invalidation scope, not frame duration: timing depends on host
      // hardware, while a button press must not restyle most of the document.
      assert.ok(largest < elementCount / 2,
        `Zoom or sidebar controls restyled ${largest}/${elementCount} elements; expected fewer than half the document`);

      // Navigate and mount the real bounded directory before tracing. The
      // regression is repeated row hover, not opening the session or table.
      await page.locator('[aria-label="Sessions"]:visible').click();
      await page.getByRole("heading", { name: "Sessions", exact: true }).waitFor();
      await page.getByRole("button", { name: "Interact with m1-session", exact: true }).click();
      await page.getByRole("heading", { name: "m1-session", exact: true }).waitFor();
      await page.getByRole("tab", { name: "Files", exact: true }).click();
      const fileBrowser = page.getByRole("region", { name: "File browser", exact: true });
      const entriesGrid = page.getByRole("grid", { name: "Files in /Users/e2e/workspace", exact: true });
      await fileBrowser.waitFor();
      await entriesGrid.waitFor();
      await page.getByText("Loaded 100 of 105 items · bounded", { exact: true }).waitFor();
      const rows = entriesGrid.locator('[data-slot="table-body"] [data-slot="table-row"]');
      assert.equal(await rows.count(), 100, "The fixture must render the populated bounded Files table");
      await entriesGrid.getByText("E2EFolder001", { exact: true }).waitFor();
      await page.evaluate("document.fonts.ready");
      await rows.first().getByRole("rowheader").hover();
      await settleRendering(page);
      if (style === "eva") {
        for (const selector of [".tabs__indicator", ".segment__indicator"]) {
          const indicators = await page.locator(selector).evaluateAll((elements) => {
            const browser = globalThis as unknown as {
              getComputedStyle(node: unknown): { opacity: string; transitionProperty: string };
            };
            return elements.map((element) => {
              const computed = browser.getComputedStyle(element);
              return { opacity: computed.opacity, transitionProperty: computed.transitionProperty };
            });
          });
          assert.ok(indicators.length > 0, `Files must render an existing ${selector} decoration`);
          for (const indicator of indicators) {
            assert.deepEqual(indicator, { opacity: "0", transitionProperty: "none" },
              `Invisible EVA ${selector} decorations must not collect transition snapshots`);
          }
        }
      }
      const filesElementCount = await page.locator("*").count();
      assert.ok(filesElementCount > 3_000, "Files hover must exercise the large directory fixture");

      devtools = await page.context().newCDPSession(page);
      const filesCompleted = new Promise<string>((accept, reject) => {
        devtools!.once("Tracing.tracingComplete", (event) => event.stream
          ? accept(event.stream) : reject(new Error("Chromium did not return the Files style trace stream")));
      });
      await devtools.send("Tracing.start", {
        categories: "devtools.timeline", transferMode: "ReturnAsStream", streamFormat: "json",
      });
      for (const index of [1, 2, 3, 1, 0]) {
        const row = rows.nth(index);
        await row.getByRole("rowheader").hover();
        await settleRendering(page);
        assert.equal(await row.getAttribute("data-hovered"), "true", "Pointer movement must activate the real table row");
      }
      await devtools.send("Tracing.end");
      const filesTrace = await readTrace(devtools, await filesCompleted);
      await devtools.detach();
      devtools = undefined;
      await writeFile(join(artifactDirectory, `${style}-files-hover.trace.json`), filesTrace);
      const filesEvents = (JSON.parse(filesTrace) as { traceEvents: StyleTraceEvent[] }).traceEvents;
      const filesCounts = filesEvents.filter((event) => event.name === "UpdateLayoutTree")
        .map((event) => event.args?.elementCount ?? event.args?.data?.elementCount)
        .filter((count): count is number => typeof count === "number");
      assert.ok(filesCounts.length > 0, "Chromium must report style recalculation for Files row hover");
      const filesLargest = Math.max(...filesCounts);
      context.diagnostic(JSON.stringify({ style, scenario: "files-row-hover", documentElements: filesElementCount, largestStyleRecalculation: filesLargest }));
      assert.ok(filesLargest < filesElementCount / 2,
        `Files hover restyled ${filesLargest}/${filesElementCount} elements; expected fewer than half the document`);

      const fileRow = entriesGrid.getByRole("row").filter({ hasText: "E2EFile081.txt" });
      await fileRow.getByRole("button", { name: "More actions for E2EFile081.txt", exact: true }).click();
      const rowActions = page.getByRole("menu").filter({ has: page.getByRole("menuitem", { name: "Download", exact: true }) });
      await rowActions.waitFor();
      assert.deepEqual((await rowActions.getByRole("menuitem").allTextContents()).slice(0, 3), ["Download", "Add to Loot", "Inspect file"]);
      await page.keyboard.press("Escape");
      await rowActions.waitFor({ state: "hidden" });
      assert.equal(await rows.count(), 100, "Hover and row actions must retain the directory content");
      assert.equal(await fileBrowser.getByRole("textbox", { name: "Remote path", exact: true }).inputValue(), "/Users/e2e/workspace");

      if (style === "eva") await assertSettingsPreviewLayout(page);
      assert.deepEqual(rendererErrors, []);
    } catch (error) {
      testFailure = error;
      throw error;
    } finally {
      await devtools?.detach().catch(() => undefined);
      const cleanupFailures: unknown[] = [];
      if (application) await cleanupOwnedApplication(application, "style invalidation", 5_000)
        .catch((error) => cleanupFailures.push(error));
      await rm(root, { recursive: true, force: true }).catch((error) => cleanupFailures.push(error));
      if (cleanupFailures.length) {
        const cleanupError = new AggregateError(cleanupFailures, "Style invalidation E2E cleanup failed");
        if (testFailure) attachCleanupFailure(testFailure, cleanupError);
        else throw cleanupError;
      }
    }
  });
}

async function readTrace(session: CDPSession, handle: string): Promise<string> {
  let trace = "";
  try {
    while (true) {
      const chunk = await session.send("IO.read", { handle });
      trace += chunk.base64Encoded ? Buffer.from(chunk.data, "base64").toString("utf8") : chunk.data;
      if (chunk.eof) return trace;
    }
  } finally {
    await session.send("IO.close", { handle });
  }
}

async function settleRendering(page: Page): Promise<void> {
  await page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
}

async function assertSettingsPreviewLayout(page: Page): Promise<void> {
  await page.locator(".app-sidebar .connection-summary--trigger:visible").click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await page.getByRole("heading", { name: "Settings", exact: true }).waitFor();
  const headers = page.locator(".card__header").filter({ has: page.locator(".eva-settings-preview") });
  assert.equal(await headers.count(), 2, "Appearance and Accessibility retain their preview headers");
  for (const header of await headers.all()) {
    const layout = await header.evaluate((element) => {
      const browser = globalThis as unknown as {
        getComputedStyle(node: unknown): { flexDirection: string; flexWrap: string; flexGrow: string; flexShrink: string; flexBasis: string };
      };
      const copy = element.querySelector(".eva-settings-preview-copy");
      const headerStyle = browser.getComputedStyle(element);
      const copyStyle = browser.getComputedStyle(copy);
      return {
        direction: headerStyle.flexDirection, wrap: headerStyle.flexWrap,
        grow: copyStyle.flexGrow, shrink: copyStyle.flexShrink, basis: copyStyle.flexBasis,
      };
    });
    assert.deepEqual(layout, { direction: "row", wrap: "wrap", grow: "1", shrink: "1", basis: "240px" },
      "Narrowing the preview selector must preserve the flexible text layout");
  }
}
