import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { _electron as electron, type ElectronApplication, type Locator, type Page } from "playwright-core";

import type { SliverDesktopAPI } from "../shared/contracts.js";
import type { TextEditorAPI } from "../shared/text-editor-contracts.js";
import { attachCleanupFailure, cleanupOwnedApplication } from "./packaged-application-update-support.js";

const CLEANUP_TIMEOUT_MS = 5_000;

test("Deploy menu and saved configurations switch managers in one isolated window", {
  timeout: 90_000,
  skip: process.platform === "win32" ? "Local deployment is not supported on Windows yet" : false,
}, async () => {
  const repositoryRoot = resolve(import.meta.dirname, "../../..");
  const temporaryRoot = await mkdtemp(join(tmpdir(), "sliver-gui-local-deployment-e2e-"));
  let application: ElectronApplication | undefined;
  let failure: unknown;
  const rendererErrors: string[] = [];

  try {
    await Promise.all(["saved", "managed", "user-data", "client"].map((name) => mkdir(join(temporaryRoot, name))));
    const serverConfigPath = join(temporaryRoot, "managed", "server.yaml");
    await writeFile(serverConfigPath, "logs:\n  level: 4\n", { mode: 0o600 });
    await writeFile(join(temporaryRoot, "saved", "local-deployment-fixture.cfg"), JSON.stringify({
      operator: "local-deployment-fixture", lhost: "127.0.0.1", lport: 31337,
      ca_certificate: "FAKE_LOCAL_DEPLOYMENT_CA", certificate: "FAKE_LOCAL_DEPLOYMENT_CERT",
      private_key: "FAKE_LOCAL_DEPLOYMENT_KEY", token: "FAKE_LOCAL_DEPLOYMENT_TOKEN",
    }), { mode: 0o600 });

    application = await electron.launch({
      args: ["--enable-sandbox", join(repositoryRoot, ".e2e-dist/src/e2e/fake-main.js"),
        `--repository-root=${repositoryRoot}`,
        `--saved-config-directory=${join(temporaryRoot, "saved")}`,
        `--managed-config-directory=${join(temporaryRoot, "managed")}`,
        `--user-data-directory=${join(temporaryRoot, "user-data")}`,
        `--console-client-root-directory=${join(temporaryRoot, "client")}`,
        "--fake-local-release-catalog", "--fake-local-install-progress",
        `--fake-local-server-config=${serverConfigPath}`],
      cwd: repositoryRoot, bypassCSP: false, chromiumSandbox: true,
    } as Parameters<typeof electron.launch>[0] & { chromiumSandbox: true });
    application.on("window", (page) => page.on("pageerror", (error) => rendererErrors.push(error.message)));
    const workspace = await application.firstWindow();
    await verifyMinisignInElectron(application, temporaryRoot);
    workspace.on("pageerror", (error) => rendererErrors.push(error.message));
    const saved = workspace.getByRole("dialog", { name: "Saved configurations" });
    await saved.waitFor();
    await setApplicationTheme(workspace, "light");
    const lightAppearance = await assertSavedDeployButtonAppearance(saved);
    const screenshotPath = process.env["SLIVER_GUI_DEPLOY_SCREENSHOT"];
    if (screenshotPath) {
      console.log("Saved configurations light button appearance:", JSON.stringify(lightAppearance));
      await saved.screenshot({ path: screenshotPath, animations: "disabled" });
    }
    await setApplicationTheme(workspace, "dark");
    const darkAppearance = await assertSavedDeployButtonAppearance(saved);
    const darkScreenshotPath = process.env["SLIVER_GUI_DEPLOY_DARK_SCREENSHOT"];
    if (darkScreenshotPath) {
      console.log("Saved configurations dark button appearance:", JSON.stringify(darkAppearance));
      await saved.screenshot({ path: darkScreenshotPath, animations: "disabled" });
    }

    const nativeMenu = await application.evaluate(({ Menu }) => {
      const topLevel = Menu.getApplicationMenu()?.items.find((item) => item.label === "Deploy");
      return {
        label: topLevel?.label,
        items: topLevel?.submenu?.items.map((item) => ({ id: item.id, label: item.label, enabled: item.enabled })) ?? [],
      };
    });
    assert.equal(nativeMenu.label, "Deploy");
    assert.ok(nativeMenu.items.some((item) => item.id === "deploy.local.header" && !item.enabled));
    assert.ok(nativeMenu.items.some((item) => item.id === "deploy.local.open" && item.enabled));
    assert.ok(nativeMenu.items.some((item) => item.id === "deploy.cloud.header" && !item.enabled));
    assert.ok(nativeMenu.items.some((item) => item.id === "cloud.deployment"));

    await invokeMenu(application, workspace, "deploy.local.open");
    const manager = await surfacePage(application, "cloud-deployment");
    await manager.getByRole("heading", { name: "Local Manager", exact: true }).waitFor();
    await assertDeploymentWindowIsolation(application, manager);
    const initialWindow = await deploymentWindowState(application);
    assert.equal(initialWindow.ids.length, 1);
    assert.equal(initialWindow.title, "Local Manager");
    const nativeManagerWindow = await application.browserWindow(manager);
    const originalManagerSize = await nativeManagerWindow.evaluate((window) => window.getSize());
    await nativeManagerWindow.evaluate((window) => window.setSize(1600, 900));
    await manager.waitForFunction(() => (globalThis as unknown as { innerWidth: number }).innerWidth > 1400);
    await assertManagerContentFillsWindow(manager, "Local Manager");

    await manager.getByRole("button", { name: "New Deployment", exact: true }).click();
    const keepRunning = manager.getByRole("checkbox", { name: "Keep server running in background" });
    assert.equal(await keepRunning.isChecked(), false);
    await manager.getByRole("textbox", { name: "Deployment Name" }).fill("Local control");

    await manager.getByRole("button", { name: "Local Manager", exact: true }).click();
    const localDestinationMenu = manager.getByRole("menu", { name: "Local Manager" }).filter({ visible: true });
    assert.equal(await localDestinationMenu.getByRole("menuitemradio", { name: "Local Manager" }).getAttribute("aria-checked"), "true");
    await localDestinationMenu.getByRole("menuitemradio", { name: "Cloud Manager" }).click();
    await manager.getByRole("heading", { name: "Cloud Manager", exact: true }).waitFor();
    assert.deepEqual(await deploymentWindowState(application), { ids: initialWindow.ids, title: "Cloud Manager" });
    await assertManagerContentFillsWindow(manager, "Cloud Manager");
    await nativeManagerWindow.evaluate((window, size) => window.setSize(size[0]!, size[1]!), originalManagerSize);
    const headerScreenshotPath = process.env["SLIVER_GUI_DEPLOY_HEADER_SCREENSHOT"];
    if (headerScreenshotPath) {
      await manager.locator("header").first().screenshot({ path: headerScreenshotPath, animations: "disabled" });
    }

    await manager.getByRole("button", { name: "Cloud Manager", exact: true }).click();
    const menuScreenshotPath = process.env["SLIVER_GUI_DEPLOY_MENU_SCREENSHOT"];
    if (menuScreenshotPath) {
      await manager.screenshot({ path: menuScreenshotPath, animations: "disabled" });
    }
    const cloudDestinationMenu = manager.getByRole("menu", { name: "Cloud Manager" }).filter({ visible: true });
    assert.equal(await cloudDestinationMenu.getByRole("menuitemradio", { name: "Cloud Manager" }).getAttribute("aria-checked"), "true");
    await cloudDestinationMenu.getByRole("menuitemradio", { name: "Local Manager" }).click();
    await manager.getByRole("heading", { name: "Local Manager", exact: true }).waitFor();
    assert.deepEqual(await deploymentWindowState(application), initialWindow);
    assert.equal(await manager.getByRole("textbox", { name: "Deployment Name" }).inputValue(), "Local control",
      "switching must preserve an in-progress Local deployment");

    await manager.getByRole("button", { name: "Review and check readiness" }).click();
    await manager.getByText("0.0.0.0:31337", { exact: true }).waitFor();
    await manager.getByText("127.0.0.1:31337", { exact: true }).waitFor();
    await manager.getByRole("button", { name: "Install Sliver Server" }).waitFor();
    assert.equal(await manager.getByText("No local deployments", { exact: true }).isVisible(), true);

    // The primary action opens Cloud; the adjacent arrow offers Local.
    await workspace.bringToFront();
    await saved.getByRole("button", { name: "Deploy", exact: true }).click();
    await manager.getByRole("heading", { name: "Managed Deployments", exact: true }).waitFor();
    assert.deepEqual(await deploymentWindowState(application), { ids: initialWindow.ids, title: "Cloud Manager" });

    await workspace.bringToFront();
    await saved.getByRole("button", { name: "Choose deployment destination" }).click();
    await workspace.getByRole("menuitem", { name: "Local Manager", exact: true }).click();
    await manager.getByRole("heading", { name: "Local Manager", exact: true }).waitFor();
    assert.deepEqual(await deploymentWindowState(application), initialWindow);
    await manager.getByRole("button", { name: "Install Sliver Server" }).waitFor();
    assert.equal(await manager.getByText("No local deployments", { exact: true }).isVisible(), true);

    await manager.getByRole("button", { name: "Install Sliver Server" }).click();
    const details = manager.getByRole("region", { name: "Deployment details" });
    await details.waitFor();
    const progress = details.getByRole("progressbar", { name: "Local control installation progress" });
    const output = details.getByRole("log", { name: "Deployment output" });
    await progress.waitFor();
    await output.getByText("Preparing local server installation").waitFor();
    await nativeManagerWindow.evaluate((window) => window.setSize(900, 600));
    await manager.waitForFunction(() => (globalThis as unknown as { innerHeight: number }).innerHeight <= 620);
    const managerScroll = manager.getByRole("region", { name: "Local deployment content" });
    const scrollMetrics = await managerScroll.evaluate((element) => ({
      overflowY: element.ownerDocument.defaultView!.getComputedStyle(element).overflowY,
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
    }));
    assert.equal(scrollMetrics.overflowY, "auto", "Local manager content must be scrollable");
    assert.ok(scrollMetrics.scrollHeight > scrollMetrics.clientHeight, "installation details must overflow the manager scroll view");
    await managerScroll.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    assert.ok(await managerScroll.evaluate((element) => element.scrollTop) > 0,
      "Local manager ScrollShadow must scroll to its content");
    await managerScroll.evaluate((element) => { element.scrollTop = 0; });
    await nativeManagerWindow.evaluate((window, size) => window.setSize(size[0]!, size[1]!), originalManagerSize);
    assert.equal(await output.getAttribute("contenteditable"), null, "installation output must be read-only");
    assert.equal(await output.getByRole("textbox").count(), 0, "installation output must have no input field");
    assert.equal(await progress.getAttribute("aria-valuenow"), "5");
    assert.equal(await details.getByRole("button", { name: "Back to deployments" }).isDisabled(), true);

    const downloading = await application.evaluate(() => {
      const control = globalThis.__SLIVER_GUI_E2E_LOCAL_INSTALL__;
      if (!control) throw new Error("Local installation fixture is unavailable");
      return control.advance();
    });
    assert.deepEqual(downloading, { phase: "downloading", percent: 35 });
    await output.getByText("Downloading verified Sliver release").waitFor();
    assert.equal(await progress.getAttribute("aria-valuenow"), "35");
    const verifying = await application.evaluate(() => globalThis.__SLIVER_GUI_E2E_LOCAL_INSTALL__!.advance());
    assert.deepEqual(verifying, { phase: "verifying", percent: 60 });
    await output.getByText("Verifying Sliver release signature").waitFor();
    assert.equal(await progress.getAttribute("aria-valuenow"), "60");

    await application.evaluate(() => globalThis.__SLIVER_GUI_E2E_LOCAL_INSTALL__!.complete());
    await waitFor(async () => (await progress.getAttribute("aria-valuenow")) === "100", "local installation reaches 100 percent");
    await waitFor(async () => details.getByRole("button", { name: "Back to deployments" }).isEnabled(), "local installation completes");
    await waitFor(async () => await details.getByRole("log").count() === 0, "terminal closes after installation");
    assert.equal(await details.getByText("0.0.0.0:31337", { exact: true }).isVisible(), true);
    assert.equal(await details.getByText("127.0.0.1:31337", { exact: true }).isVisible(), true);
    await details.getByRole("button", { name: "View installation output" }).click();
    await output.getByText("Local Sliver server is ready").waitFor();
    assert.equal(await output.getByText("Sliver server runtime started").count(), 0,
      "installation output must not include runtime logs");
    await details.getByRole("button", { name: "Hide terminal" }).click();
    await waitFor(async () => await details.getByRole("log").count() === 0, "installation output closes");
    await details.getByRole("button", { name: "View server logs" }).click();
    const serverLogs = details.getByRole("log", { name: "Server logs" });
    await serverLogs.getByText("Sliver server runtime started").waitFor();
    const coloredInfo = serverLogs.getByText("INFO", { exact: true });
    await coloredInfo.waitFor();
    assert.equal(await coloredInfo.evaluate((element) => element.ownerDocument.defaultView!.getComputedStyle(element).color),
      "rgb(17, 168, 205)", "Sliver ANSI color codes should render as terminal colors");
    assert.equal(await serverLogs.evaluate((element) => element.textContent?.includes("[36m")), false,
      "server logs should not display raw ANSI escape codes");
    assert.equal(await serverLogs.getAttribute("contenteditable"), null, "server logs must be read-only");
    assert.equal(await serverLogs.getByRole("textbox").count(), 0, "server logs must have no input field");
    assert.equal(await serverLogs.getByText("Local Sliver server is ready").count(), 0,
      "server logs must not include installation output");
    await application.evaluate(() => globalThis.__SLIVER_GUI_E2E_LOCAL_INSTALL__!.appendServerLog("Accepted test operator"));
    await serverLogs.getByText("Accepted test operator").waitFor();
    const serverLogScreenshotPath = process.env["SLIVER_GUI_LOCAL_SERVER_LOG_SCREENSHOT"];
    if (serverLogScreenshotPath) {
      await details.screenshot({ path: serverLogScreenshotPath, animations: "disabled" });
    }
    await details.getByRole("button", { name: "Hide terminal" }).click();
    await waitFor(async () => await details.getByRole("log").count() === 0, "server logs close");
    const localDetailScreenshotPath = process.env["SLIVER_GUI_LOCAL_DETAIL_SCREENSHOT"];
    if (localDetailScreenshotPath) {
      await details.screenshot({ path: localDetailScreenshotPath, animations: "disabled" });
    }
    await details.getByRole("button", { name: "Back to deployments" }).click();
    await manager.getByRole("button", { name: "View details" }).click();
    await waitFor(async () => await details.getByRole("log").count() === 0, "terminal stays closed when details reopen");
    await details.getByRole("button", { name: "View server logs" }).click();
    await serverLogs.getByText("Accepted test operator").waitFor();
    await details.getByRole("button", { name: "Edit server config" }).click();
    const editor = await surfacePage(application, "text-editor");
    await editor.getByRole("heading", { name: "server.yaml", exact: true }).waitFor();
    const configDocument = await editor.evaluate(() =>
      (globalThis as typeof globalThis & { textEditor: TextEditorAPI }).textEditor.getDocument());
    if (!configDocument.ok) throw new Error("The local server config did not open in Monaco");
    assert.equal(configDocument.value.text, "logs:\n  level: 4\n");
    assert.equal(configDocument.value.language, "yaml");
    assert.equal(configDocument.value.readOnly, false);
    await editor.locator(".monaco-editor").waitFor();
    const updatedServerConfig = "logs:\n  level: 5\n";
    await editor.getByRole("textbox", { name: "Document text" }).focus();
    await editor.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A");
    // Replace the level digit without invoking Monaco's multiline autoindent.
    await editor.keyboard.press("ArrowRight");
    await editor.keyboard.press("ArrowLeft");
    await editor.keyboard.press("Backspace");
    await editor.keyboard.insertText("5");
    await editor.getByText("Unsaved changes", { exact: true }).waitFor();
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await editor.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await readFile(serverConfigPath, "utf8"), updatedServerConfig,
      "Monaco saves the selected local server config");

    await manager.bringToFront();
    await details.getByRole("button", { name: "Back to deployments" }).click();
    for (const [kind, index] of [["builder", 1], ["crackstation", 2]] as const) {
      const worker = await application.evaluate((_electron, workerKind) =>
        globalThis.__SLIVER_GUI_E2E_LOCAL_INSTALL__!.addWorker(workerKind), kind);
      await manager.getByRole("button", { name: "View details" }).nth(index).click();
      const workerDetails = manager.getByRole("region", { name: "Deployment details" });
      const label = kind === "builder" ? "Builder" : "Crackstation";
      await workerDetails.getByRole("button", { name: `View ${kind} logs` }).click();
      const workerLog = workerDetails.getByRole("log", { name: `${label} logs` });
      await workerLog.getByText(`${worker.name} runtime started`).waitFor();
      assert.equal(await workerLog.getAttribute("contenteditable"), null, "worker logs must be read-only");
      await application.evaluate((_electron, id) =>
        globalThis.__SLIVER_GUI_E2E_LOCAL_INSTALL__!.appendWorkerLog(id, "Worker heartbeat"), worker.id);
      await workerLog.getByText("Worker heartbeat").waitFor();
      await workerDetails.getByRole("button", { name: "Back to deployments" }).click();
    }
    assert.deepEqual(rendererErrors, []);
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    const cleanupFailures: unknown[] = [];
    if (application) {
      await cleanupOwnedApplication(application, "local deployment", CLEANUP_TIMEOUT_MS)
        .catch((error) => cleanupFailures.push(error));
    }
    await rm(temporaryRoot, { recursive: true, force: true }).catch((error) => cleanupFailures.push(error));
    if (cleanupFailures.length > 0) {
      const cleanupError = new AggregateError(cleanupFailures, "Local deployment E2E cleanup failed");
      if (failure) {
        attachCleanupFailure(failure, cleanupError);
        console.error("Failed to clean local deployment E2E resources", cleanupError);
      } else {
        throw cleanupError;
      }
    }
  }
});

async function assertManagerContentFillsWindow(page: Page, name: string): Promise<void> {
  const layout = await page.locator(".auxiliary-window-content:visible").evaluate((element) => {
    const parent = element.parentElement;
    if (!parent) throw new Error("Manager content has no parent viewport");
    const style = element.ownerDocument.defaultView!.getComputedStyle(element);
    return {
      contentWidth: element.getBoundingClientRect().width,
      viewportWidth: parent.clientWidth,
      paddingLeft: Number.parseFloat(style.paddingLeft),
      paddingRight: Number.parseFloat(style.paddingRight),
    };
  });
  assert.ok(layout.viewportWidth > 1400, `${name} must be checked in a wide window`);
  assert.ok(Math.abs(layout.contentWidth - layout.viewportWidth) <= 1,
    `${name} content should fill the window: ${JSON.stringify(layout)}`);
  assert.ok(layout.paddingLeft >= 24 && layout.paddingRight >= 24,
    `${name} must retain its side margins: ${JSON.stringify(layout)}`);
}

/** Host Node signs the fixture; the verifier must succeed in Electron's embedded Node. */
async function verifyMinisignInElectron(application: ElectronApplication, root: string): Promise<void> {
  const fileName = "sliver-server_darwin-arm64";
  const artifact = Buffer.from("deterministic Local Deployment verifier fixture\n", "utf8");
  const artifactPath = join(root, fileName);
  await writeFile(artifactPath, artifact, { mode: 0o600 });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const keyId = Buffer.from("0102030405060708", "hex");
  const rawPublicKey = Buffer.from(publicKey.export({ format: "der", type: "spki" })).subarray(-32);
  const minisignPublicKey = Buffer.concat([Buffer.from("Ed", "ascii"), keyId, rawPublicKey]).toString("base64");
  const digest = createHash("blake2b512").update(artifact).digest();
  const messageSignature = sign(null, digest, privateKey);
  const trustedComment = `timestamp:1788721200\tfile:${fileName}`;
  const commentSignature = sign(null,
    Buffer.concat([messageSignature, Buffer.from(trustedComment, "utf8")]), privateKey);
  const signature = Buffer.from([
    "untrusted comment: deterministic Electron verifier fixture",
    Buffer.concat([Buffer.from("ED", "ascii"), keyId, messageSignature]).toString("base64"),
    `trusted comment: ${trustedComment}`,
    commentSignature.toString("base64"),
    "",
  ].join("\n"), "utf8");
  const verified = await application.evaluate(async (_electron, input) => {
    await globalThis.__SLIVER_GUI_E2E_VERIFY_MINISIGN__(
      input.artifactPath, Uint8Array.from(input.signature), input.fileName, input.publicKey);
    return true;
  }, { artifactPath, signature: [...signature], fileName, publicKey: minisignPublicKey });
  assert.equal(verified, true, "Electron's embedded Node must verify a valid Minisign release fixture");
}

async function assertDeploymentWindowIsolation(application: ElectronApplication, page: Page): Promise<void> {
  const native = await application.evaluate(({ BrowserWindow, session }) => {
    const window = BrowserWindow.getAllWindows().find((candidate) =>
      candidate.webContents.getURL() === "sliver://app/index.html?surface=cloud-deployment");
    if (!window) return null;
    const preferences = (window.webContents as typeof window.webContents & {
      getLastWebPreferences(): Record<string, unknown>;
    }).getLastWebPreferences();
    return {
      isolatedSession: window.webContents.session !== session.defaultSession,
      sandbox: preferences["sandbox"],
      contextIsolation: preferences["contextIsolation"],
      nodeIntegration: preferences["nodeIntegration"],
    };
  });
  assert.deepEqual(native, {
    isolatedSession: true, sandbox: true, contextIsolation: true, nodeIntegration: false,
  });
  const bridge = await page.evaluate(() => {
    const globals = globalThis as typeof globalThis & {
      cloudDeployment: Record<string, unknown>;
      localDeployment: Record<string, unknown>;
      deploymentManager: Record<string, unknown>;
    };
    return {
      methods: Object.keys(globals.localDeployment).sort(),
      hasSliver: Reflect.has(globals, "sliver"),
      hasCloudDeployment: Reflect.has(globals, "cloudDeployment"),
      hasDeploymentManager: Reflect.has(globals, "deploymentManager"),
      bridgesFrozen: [globals.cloudDeployment, globals.localDeployment, globals.deploymentManager].every(Object.isFrozen),
      hasIpcRenderer: Reflect.has(globals, "ipcRenderer"),
      hasNodeRequire: Reflect.has(globals, "require"),
      hasNodeProcess: Reflect.has(globals, "process"),
    };
  });
  assert.deepEqual(bridge, {
    methods: ["chooseSshPrivateKey", "configureRemoteSsh", "create", "getApplicationSettings", "getInstallProgress", "getLogs",
      "onApplicationSettingsChanged", "onChanged", "onInstallProgress", "openCloudDeploymentWindow", "preflight",
      "openServerConfig", "remove", "snapshot", "start", "stop"].sort(),
    hasSliver: false, hasCloudDeployment: true, hasDeploymentManager: true, bridgesFrozen: true,
    hasIpcRenderer: false,
    hasNodeRequire: false, hasNodeProcess: false,
  });
}

async function buttonAppearance(button: Locator): Promise<{ height: number; background: string; foreground: string }> {
  return button.evaluate((element) => {
    const style = element.ownerDocument.defaultView?.getComputedStyle(element);
    if (!style) throw new Error("Button style is unavailable");
    return {
      height: element.getBoundingClientRect().height,
      background: style.backgroundColor,
      foreground: style.color,
    };
  });
}

async function assertSavedDeployButtonAppearance(saved: Locator): Promise<{
  deployAppearance: Awaited<ReturnType<typeof buttonAppearance>>;
  destinationAppearance: Awaited<ReturnType<typeof buttonAppearance>>;
  neutralAppearance: Awaited<ReturnType<typeof buttonAppearance>>;
  connectAppearance: Awaited<ReturnType<typeof buttonAppearance>>;
}> {
  const [deployAppearance, destinationAppearance, neutralAppearance, connectAppearance] = await Promise.all([
    buttonAppearance(saved.getByRole("button", { name: "Deploy", exact: true })),
    buttonAppearance(saved.getByRole("button", { name: "Choose deployment destination" })),
    buttonAppearance(saved.getByRole("button", { name: "Import file", exact: true })),
    buttonAppearance(saved.getByRole("button", { name: "Connect", exact: true })),
  ]);
  assert.ok(Math.abs(deployAppearance.height - destinationAppearance.height) <= 1,
    "Deploy button and destination arrow must have the same rendered height");
  assert.equal(destinationAppearance.background, deployAppearance.background,
    "Deploy button and destination arrow must share the neutral background");
  assert.equal(destinationAppearance.foreground, deployAppearance.foreground,
    "Deploy button and destination arrow must share the neutral foreground");
  assert.equal(destinationAppearance.background, neutralAppearance.background,
    "Deploy destination arrow must have the neutral background");
  assert.equal(destinationAppearance.foreground, neutralAppearance.foreground,
    "Deploy destination arrow must have the neutral foreground");
  assert.notEqual(destinationAppearance.background, connectAppearance.background,
    "Deploy destination arrow must not use the primary action color");
  return { deployAppearance, destinationAppearance, neutralAppearance, connectAppearance };
}

async function setApplicationTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  const updated = await page.evaluate(async (nextTheme) => {
    const api = (globalThis as unknown as { sliver: SliverDesktopAPI }).sliver;
    const settings = await api.getApplicationSettings();
    return api.updateApplicationSettings({
      expectedRevision: settings.revision,
      settings: {
        theme: nextTheme, appIcon: settings.appIcon, reduceMotion: settings.reduceMotion,
        language: settings.language,
        interfaceStyle: settings.interfaceStyle,
        disableWindowTransparency: settings.disableWindowTransparency,
        reportScreenshotDirectory: settings.reportScreenshotDirectory,
        commandPaletteShortcut: settings.commandPaletteShortcut, keyboardShortcuts: settings.keyboardShortcuts,
        terminal: settings.terminal, overview: settings.overview, rdp: settings.rdp,
      },
    });
  }, theme);
  assert.equal(updated.ok, true, updated.error ?? "Application theme must save");
  await page.locator(`html.${theme}`).waitFor();
}

async function surfacePage(application: ElectronApplication, surface: string): Promise<Page> {
  let page: Page | undefined;
  await waitFor(async () => {
    page = application.windows().find((candidate) => !candidate.isClosed() &&
      candidate.url() === `sliver://app/index.html?surface=${surface}`);
    return Boolean(page);
  }, `${surface} window opens`);
  return page!;
}

async function deploymentWindowState(application: ElectronApplication): Promise<{ ids: number[]; title: string | undefined }> {
  return application.evaluate(({ BrowserWindow }) => {
    const windows = BrowserWindow.getAllWindows().filter((candidate) =>
      candidate.webContents.getURL() === "sliver://app/index.html?surface=cloud-deployment");
    return { ids: windows.map((window) => window.id), title: windows[0]?.getTitle() };
  });
}

async function invokeMenu(application: ElectronApplication, page: Page, itemId: string): Promise<void> {
  await waitFor(() => application.evaluate(({ BrowserWindow, Menu }, input) => {
    const focused = BrowserWindow.getAllWindows().find((candidate) => candidate.webContents.getURL() === input.url);
    if (!focused) return false;
    focused.show();
    focused.focus();
    focused.webContents.focus();
    const item = Menu.getApplicationMenu()?.getMenuItemById(input.itemId);
    if (!item?.enabled || typeof item.click !== "function") return false;
    Reflect.apply(item.click, item, [item, focused, {}]);
    return true;
  }, { itemId, url: page.url() }), `${itemId} menu is available`);
}

async function waitFor(predicate: () => Promise<boolean>, description: string): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`Timed out: ${description}`);
}
