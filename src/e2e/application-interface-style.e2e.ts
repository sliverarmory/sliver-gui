import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { _electron as electron, type ElectronApplication, type Locator, type Page } from "playwright-core";

import type { ApplicationInterfaceStyle } from "../shared/application-settings-contracts.js";
import type { ApplicationUpdateState } from "../shared/application-update-contracts.js";
import { IPC } from "../shared/contracts.js";
import { assertMonacoTheme } from "./monaco-appearance.js";
import { cleanupOwnedApplication } from "./packaged-application-update-support.js";

const repositoryRoot = resolve(import.meta.dirname, "../../..");
const screenshots = join(repositoryRoot, "artifacts", "eva-ui");

test("the interface changes across open windows and portals, preserves an editor draft, and survives restart", {
  timeout: 90_000,
}, async () => {
  const root = await mkdtemp(join(tmpdir(), "sliver-gui-interface-style-"));
  let application: ElectronApplication | undefined;
  const launch = () => electron.launch({
    args: [
      "--enable-sandbox",
      ...(process.platform === "darwin" ? ["--password-store=basic", "--use-mock-keychain"] : []),
      join(repositoryRoot, ".e2e-dist/src/e2e/fake-main.js"),
      `--repository-root=${repositoryRoot}`,
      `--saved-config-directory=${join(root, "saved")}`,
      `--managed-config-directory=${join(root, "managed")}`,
      `--user-data-directory=${join(root, "user-data")}`,
      `--console-client-root-directory=${join(root, "client")}`,
      "--preferred-system-languages=en",
    ],
    cwd: repositoryRoot,
    env: { ...process.env, SLIVER_GUI_E2E_INTERFACE_STYLE: "classic" },
    bypassCSP: false,
  });

  try {
    await Promise.all(["saved", "managed", "client", "user-data"].map((name) => mkdir(join(root, name))));
    await mkdir(screenshots, { recursive: true });
    application = await launch();
    const workspace = await application.firstWindow();
    workspace.setDefaultTimeout(10_000);
    await workspace.emulateMedia({ reducedMotion: "reduce" });
    await workspace.getByRole("dialog", { name: "Saved configurations" }).getByRole("button", { name: "Cancel" }).click();
    await openSettings(workspace);
    await waitForStyle(workspace, "classic");
    const colorTheme = workspace.getByRole("radiogroup", { name: "Color theme", exact: true });
    assert.equal(await colorTheme.getAttribute("data-slot"), "segment");
    const reduceMotion = workspace.getByRole("switch", { name: "Reduce motion", exact: true });
    const initialMotion = await reduceMotion.isChecked();
    await colorTheme.getByRole("radio", { name: "Light", exact: true }).click();
    await colorTheme.getByRole("radio", { name: "Light", exact: true, checked: true, disabled: false }).waitFor();
    await workspace.locator('html[data-theme="light"]').waitFor();
    const classicHeading = workspace.getByRole("heading", { name: "Appearance", exact: true });
    await classicHeading.scrollIntoViewIfNeeded();
    await workspace.screenshot({ path: join(screenshots, "settings-classic.png"), animations: "disabled" });

    const editor = await openEditor(application, workspace);
    await assertMonacoTheme(editor, "vs");
    const buffer = editor.getByRole("textbox", { name: "Document text", exact: true });
    await buffer.focus();
    // One word forms a single Monaco typing undo group.
    await editor.keyboard.insertText("Draft");
    const draft = editor.locator(".view-line").filter({ hasText: "Draft" });
    await draft.waitFor();
    const originalBuffer = await buffer.elementHandle();
    assert.ok(originalBuffer);
    const dirty = editor.getByText("Unsaved changes", { exact: true });
    await dirty.waitFor();
    assert.equal(await editor.locator(".eu-sync-plate").count(), 0);

    await workspace.bringToFront();
    await chooseStyle(workspace, "eva");
    await colorTheme.locator('.eu-seg-item[aria-checked="true"]').waitFor();
    await workspace.locator('.eu-switch[role="switch"]').first().waitFor();
    await reduceMotion.press("Space");
    await workspace.getByRole("switch", { name: "Reduce motion", checked: !initialMotion }).waitFor();
    await waitForStyle(editor, "eva");
    assert.equal(await application.evaluate(({ nativeTheme }) => nativeTheme.themeSource), "light");
    assert.equal(await workspace.locator("html").getAttribute("data-theme"), "light");
    assert.equal(await editor.locator("html").getAttribute("data-theme"), "light");
    await assertMonacoTheme(editor, "vs-dark");
    await draft.waitFor();
    await editor.locator('.eu-sync-plate[role="status"][data-tone="warn"]').filter({ hasText: "Unsaved changes" }).waitFor();
    assert.equal(await buffer.evaluate((field, original) => field === original, originalBuffer), true);
    await workspace.screenshot({ path: join(screenshots, "settings-eva.png"), animations: "disabled" });
    await editor.screenshot({ path: join(screenshots, "editor-eva.png"), animations: "disabled" });

    await verifyEvaNavigation(application, workspace);

    // Undo the draft through the same mounted editor before restarting the fixture.
    await editor.bringToFront();
    await editor.getByRole("button", { name: "Undo", exact: true }).click();
    await editor.locator('.eu-sync-plate[role="status"][data-tone="ok"]').filter({ hasText: "Saved" }).waitFor();

    const persisted = JSON.parse(await readFile(join(root, "client", "gui", "application-settings.json"), "utf8"));
    assert.equal(persisted.interfaceStyle, "eva");
    assert.equal(persisted.theme, "light");
    await assertOffline(application);
    await cleanupOwnedApplication(application, "Eva interface restart", 5_000);
    application = undefined;
    application = await launch();
    const restarted = await application.firstWindow();
    restarted.setDefaultTimeout(10_000);
    await waitForStyle(restarted, "eva");
    const picker = restarted.getByRole("dialog", { name: "Saved configurations" });
    const cancel = picker.getByRole("button", { name: "Cancel", exact: true });
    await cancel.waitFor();
    for (const name of ["Cancel", "Open file"]) {
      const visual = await picker.getByRole("button", { name, exact: true }).evaluate(async (button) => {
        const document = button.ownerDocument;
        const style = document.defaultView!.getComputedStyle(button);
        const family = style.fontFamily.split(",")[0]!.trim().replace(/^["']|["']$/gu, "");
        const faces: { status: string; weight: string }[] = await document.fonts.load(
          `${style.fontWeight} ${style.fontSize} "${family}"`, button.textContent ?? "",
        );
        return {
          monolith: button.matches('.eu-btn[data-variant="monolith"]'),
          portaled: !button.closest("#root"),
          accent: style.getPropertyValue("--eu-accent").trim(),
          textTransform: style.textTransform,
          family,
          weight: style.fontWeight,
          loadedFace: faces.some((face) => face.status === "loaded" && face.weight === "700"),
        };
      });
      assert.deepEqual(visual, {
        monolith: true, portaled: true, accent: "#f08724", textTransform: "uppercase",
        family: "Eva Newsreader", weight: "700", loadedFace: true,
      }, name);
    }
    await restarted.screenshot({ path: join(screenshots, "saved-configurations-eva.png"), animations: "disabled" });
    await cancel.click();
    await openSettings(restarted);
    await restarted.getByRole("radio", { name: "Eva UI", checked: true }).waitFor();
    const restoredEditor = await openEditor(application, restarted);
    await waitForStyle(restoredEditor, "eva");
    assert.equal(await application.evaluate(({ nativeTheme }) => nativeTheme.themeSource), "light");
    await assertMonacoTheme(restoredEditor, "vs-dark");
    await restarted.bringToFront();
    // Drive the existing update toast through preload without starting a download.
    const preview = await application.browserWindow(restarted);
    await preview.evaluate((window, event) => window.webContents.send(event.channel, event.state), {
      channel: IPC.applicationUpdateChanged,
      state: { status: "downloading", revision: 100, currentVersion: "0.1.0", availableVersion: "0.2.0",
        progressPercent: 40 } satisfies ApplicationUpdateState,
    });
    const download = restarted.getByRole("progressbar", { name: "Downloading application update 0.2.0" });
    await download.locator(".eu-mtr-fill").waitFor();
    assert.equal(await download.getAttribute("aria-valuenow"), "40");
    const track = await download.locator(".eu-prog-track").boundingBox();
    const fill = await download.locator(".eu-mtr-fill").boundingBox();
    assert.ok(track && fill && Math.abs(fill.width / track.width - 0.4) < 0.02, "Eva gauge draws 40% progress");
    await chooseStyle(restarted, "classic");
    await restarted.locator(".app-sidebar .brand-mark__image").waitFor();
    await download.locator(".progress-bar__fill").waitFor();
    assert.equal(await download.getAttribute("aria-valuenow"), "40");
    assert.equal(await restarted.getByRole("radiogroup", { name: "Color theme" }).getAttribute("data-slot"), "segment");
    const classicMotion = restarted.getByRole("switch", { name: "Reduce motion", checked: !initialMotion });
    await classicMotion.press("Space");
    await restarted.getByRole("switch", { name: "Reduce motion", checked: initialMotion }).waitFor();
    await waitForStyle(restoredEditor, "classic");
    await assertMonacoTheme(restoredEditor, "vs");
    await restoredEditor.getByRole("status").filter({ hasText: "Saved" }).waitFor();
    assert.equal(await restoredEditor.locator(".eu-sync-plate").count(), 0);
    assert.equal(await restarted.locator(".eu-btn").count(), 0);
    assert.equal(await restoredEditor.locator(".eu-btn").count(), 0);
    await assertOffline(application);
  } finally {
    try {
      if (application) await cleanupOwnedApplication(application, "interface style", 5_000);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

test("Eva configurations stay legible and modal backdrops cover the viewport without a color tint", {
  timeout: 60_000,
}, async () => {
  const root = await mkdtemp(join(tmpdir(), "sliver-gui-eva-backdrop-"));
  const saved = join(root, "saved");
  const managed = join(root, "managed");
  const userData = join(root, "user-data");
  const client = join(root, "client");
  const configPath = join(root, "preview-operator.cfg");
  let application: ElectronApplication | undefined;
  try {
    await Promise.all([saved, managed, userData, client].map((directory) => mkdir(directory)));
    const config = JSON.stringify({
      operator: "m0-e2e-operator",
      lhost: "127.0.0.1",
      lport: 31337,
      ca_certificate: "FAKE_CA_M0_DO_NOT_RENDER",
      certificate: "FAKE_CERT_M0_DO_NOT_RENDER",
      private_key: "FAKE_PRIVATE_KEY_M0_DO_NOT_RENDER",
      token: "FAKE_TOKEN_M0_DO_NOT_RENDER",
    });
    await Promise.all([
      writeFile(configPath, config, { mode: 0o600 }),
      writeFile(join(saved, "saved-preview.cfg"), config, { mode: 0o600 }),
    ]);

    application = await electron.launch({
      args: [
        "--enable-sandbox",
        ...(process.platform === "darwin" ? ["--password-store=basic", "--use-mock-keychain"] : []),
        join(repositoryRoot, ".e2e-dist/src/e2e/fake-main.js"),
        `--repository-root=${repositoryRoot}`,
        `--saved-config-directory=${saved}`,
        `--managed-config-directory=${managed}`,
        `--user-data-directory=${userData}`,
        `--console-client-root-directory=${client}`,
        "--preferred-system-languages=en",
      ],
      cwd: repositoryRoot,
      env: { ...process.env, SLIVER_GUI_E2E_INTERFACE_STYLE: "eva" },
      bypassCSP: false,
    });
    const page = await application.firstWindow();
    await page.emulateMedia({ reducedMotion: "reduce" });
    const selector = page.getByRole("dialog", { name: "Saved configurations" });
    await selector.waitFor();
    await assertEvaViewportBackdrop(page, ".modal__backdrop");
    const configuration = selector.getByRole("option").first();
    await configuration.hover();
    await configuration.and(page.locator('[data-hovered="true"]')).waitFor();
    await assertConfigurationContrast(configuration, "hover");
    await mkdir(screenshots, { recursive: true });
    await page.screenshot({ path: join(screenshots, "saved-configuration-hover-eva.png"), animations: "disabled" });
    await page.mouse.move(0, 0);
    await configuration.focus();
    // Leave the option, then enter it through actual keyboard navigation.
    // Home on the only option does not move focus after pointer interaction.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await configuration.and(page.locator('[data-focus-visible="true"]')).waitFor();
    assert.equal(await configuration.evaluate((element) => element.matches(":focus")), true,
      "The saved configuration must receive keyboard focus");
    assert.notEqual(await configuration.getAttribute("data-hovered"), "true");
    await assertConfigurationContrast(configuration, "keyboard focus");
    await selector.getByRole("button", { name: "Forget", exact: true }).click();
    const forget = page.getByRole("alertdialog", { name: "Forget this configuration?" });
    await forget.waitFor();
    await assertEvaViewportBackdrop(page, ".eu-dialog-backdrop");
    await forget.getByRole("button", { name: "Cancel" }).click();
    await page.locator(".eu-dialog-backdrop").waitFor({ state: "detached" });
    await selector.waitFor();
    await application.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, configPath);
    await page.getByRole("button", { name: /choose.*file|open file|connect (?:from |external )file/i }).click();
    await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
    await page.locator('[aria-label="Jobs & listeners"]:visible').click();
    await page.getByRole("heading", { name: "Jobs & listeners", exact: true }).waitFor();

    for (const [trigger, title] of [
      ["Stop all", "Stop all reviewed server jobs?"],
      ["Stop job 41", "Stop this reviewed server job?"],
    ] as const) {
      await page.getByRole("button", { name: trigger, exact: true }).click();
      const confirmation = page.getByRole("alertdialog", { name: title });
      await confirmation.waitFor();
      await assertEvaViewportBackdrop(page, ".eu-dialog-backdrop");
      await confirmation.getByRole("button", { name: "Cancel" }).click();
      await page.locator(".eu-dialog-backdrop").waitFor({ state: "detached" });
    }
    await page.locator('.app-header button[aria-label="Open command palette"]').click();
    await page.getByRole("dialog", { name: "Command palette", exact: true }).waitFor();
    await assertEvaViewportBackdrop(page, ".command__backdrop");
    await page.keyboard.press("Escape");
    await page.locator(".command__backdrop").waitFor({ state: "detached" });
  } finally {
    if (application) await cleanupOwnedApplication(application, "Eva stop backdrop", 5_000);
    await rm(root, { recursive: true, force: true });
  }
});

async function assertEvaViewportBackdrop(page: Page, selector: string): Promise<void> {
  const backdrop = page.locator(selector);
  await backdrop.waitFor({ state: "visible" });
  const rect = await backdrop.boundingBox();
  const viewport = await page.evaluate(() => {
    const browser = globalThis as unknown as { innerWidth: number; innerHeight: number };
    return { width: browser.innerWidth, height: browser.innerHeight };
  });
  assert.ok(rect);
  assert.deepEqual(
    [rect.x, rect.y, rect.width, rect.height],
    [0, 0, viewport.width, viewport.height],
    "The backdrop must cover the Electron window",
  );
  const paint = await backdrop.evaluate((element) => {
    const browser = globalThis as unknown as {
      getComputedStyle(node: unknown): { backgroundColor: string; backdropFilter: string };
    };
    const style = browser.getComputedStyle(element);
    return { background: style.backgroundColor, filter: style.backdropFilter };
  });
  assert.notEqual(paint.background, "rgba(0, 0, 0, 0)");
  const [red, green, blue, alpha] = parseBrowserColor(paint.background);
  assert.equal(red, green, "The backdrop must have a neutral tint");
  assert.equal(green, blue, "The backdrop must have a neutral tint");
  assert.ok(alpha > 0 && alpha < 1, "The backdrop must dim the content without hiding it");
  assert.match(paint.filter, /blur\(/u);
}

async function assertConfigurationContrast(configuration: Locator, state: string): Promise<void> {
  // Reduced motion must apply inherited text colors immediately. Waiting extra
  // frames here would hide transitions accidentally created on static wrappers.
  const paint = await configuration.evaluate((element) => {
    const browser = globalThis as unknown as {
      getComputedStyle(node: unknown): { backgroundColor: string; color: string; transitionDuration: string };
    };
    return {
      background: browser.getComputedStyle(element).backgroundColor,
      foregrounds: Array.from(element.querySelectorAll(".text-muted, .text-muted span, .text-muted time, .text-muted svg"),
        (node) => browser.getComputedStyle(node).color),
      transitionDurations: [...new Set([element, ...Array.from(element.querySelectorAll("*"))]
        .map((node) => browser.getComputedStyle(node).transitionDuration))],
    };
  });
  assert.deepEqual(paint.transitionDurations, ["0s"],
    "Reduced motion must not introduce color transitions on configuration wrappers or captions");
  assert.ok(paint.foregrounds.length >= 7, "Check the filename, endpoint, date, and their icons");
  const background = parseBrowserColor(paint.background);
  assert.equal(background[3], 1, "Contrast is measured against the opaque highlighted row");
  const luminance = (channels: readonly number[]): number => channels.slice(0, 3)
    .map((value) => value / 255)
    .map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index]!, 0);
  const backgroundLuminance = luminance(background);
  for (const color of paint.foregrounds) {
    const foreground = parseBrowserColor(color);
    const foregroundLuminance = luminance(foreground.slice(0, 3)
      .map((channel, index) => channel * foreground[3] + background[index]! * (1 - foreground[3])));
    const ratio = (Math.max(backgroundLuminance, foregroundLuminance) + 0.05)
      / (Math.min(backgroundLuminance, foregroundLuminance) + 0.05);
    assert.ok(ratio >= 4.5, `Configuration metadata on ${state} must reach 4.5:1 contrast; got ${ratio.toFixed(2)}:1 (${color} on ${paint.background})`);
  }
}

function parseBrowserColor(color: string): [number, number, number, number] {
  // Chromium serializes color-mix() as color(srgb), and ordinary colors as rgb(a).
  const match = /^(?:rgba?\(|color\(srgb\s+)([^)]+)\)$/u.exec(color);
  assert.ok(match, `Unsupported computed color: ${color}`);
  const channels = match[1]!.trim().split(/[\s,/]+/u).map(Number);
  const scale = color.startsWith("color(srgb") ? 255 : 1;
  return [channels[0]! * scale, channels[1]! * scale, channels[2]! * scale, channels[3] ?? 1];
}

async function assertEvaSidebarTransparency(sidebar: Locator): Promise<void> {
  const background = await sidebar.evaluate((element) => {
    const browser = globalThis as unknown as { getComputedStyle(node: unknown): { backgroundColor: string } };
    return browser.getComputedStyle(element).backgroundColor;
  });
  const alpha = parseBrowserColor(background)[3];
  assert.ok(alpha > 0 && alpha <= 0.65, `Eva sidebar must let the background show through; got opacity ${alpha}`);
}

async function openSettings(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Application menu, offline" }).click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await page.getByRole("heading", { name: "Settings", exact: true }).waitFor();
}

async function chooseStyle(page: Page, style: ApplicationInterfaceStyle): Promise<void> {
  const heading = page.getByRole("heading", { name: "Settings", level: 1 });
  const existingHeading = await heading.elementHandle();
  assert.ok(existingHeading);
  const label = style === "eva" ? "Eva UI" : "Classic";
  const group = page.getByRole("radiogroup", { name: "Interface style", exact: true });
  await group.getByRole("radio", { name: label, exact: true }).press("Space");
  const selected = group.getByRole("radio", { name: label, checked: true, disabled: false });
  await selected.waitFor();
  await waitForStyle(page, style);
  assert.equal(await selected.evaluate((radio) => radio === radio.ownerDocument.activeElement), true,
    "Switching the interface by keyboard must keep focus on the selected style");
  assert.equal(await heading.evaluate((visible, original) => visible === original, existingHeading), true,
    "Switching the interface must preserve the current Settings page");
}

async function waitForStyle(page: Page, style: ApplicationInterfaceStyle): Promise<void> {
  const selector = style === "eva"
    ? 'html[data-interface-style="eva"] > body.eu-shell[data-theme="amber"]'
    : "html:not([data-interface-style]) > body:not(.eu-shell):not([data-theme])";
  await page.locator(selector).waitFor({ state: "attached" });
}

async function verifyEvaNavigation(application: ElectronApplication, page: Page): Promise<void> {
  const collapse = page.getByRole("button", { name: "Collapse sidebar", exact: true });
  const expand = page.getByRole("button", { name: "Expand sidebar", exact: true });
  await assertEvaSidebarTransparency(page.locator(".sidebar.app-sidebar"));
  await collapse.click();
  const compact = page.locator('nav.eva-navigation[data-compact="true"]');
  await compact.waitFor();
  assert.equal(await page.locator(".eva-masthead, .app-sidebar .brand-mark__image").count(), 0);
  const overview = compact.locator('[aria-label="Overview"]');
  await overview.focus();
  await page.keyboard.press("Enter");
  const overviewHeading = page.getByRole("heading", { name: "Overview", level: 1, exact: true });
  await overviewHeading.waitFor();
  await overview.locator('[aria-current="page"]').waitFor();
  await expand.click();
  await page.locator('nav.eva-navigation[data-compact="false"]').waitFor();
  await page.locator(".eva-masthead__name", { hasText: "Sliver Desktop" }).waitFor();
  assert.equal(await page.locator(".eva-masthead img").count(), 0);
  await page.locator('[data-testid="topology-graph"][aria-busy="false"]').waitFor();
  await page.locator(".overview-page__summary .eu-sync-ro-v").waitFor();
  await page.locator('.overview-page__summary .eu-sync-plate[data-tone="neutral"]').waitFor();
  await page.screenshot({ path: join(screenshots, "overview-eva.png"), animations: "disabled" });

  const native = await application.browserWindow(page);
  const dimensions = await native.evaluate((window) => {
    const [width, height] = window.getSize();
    const [minWidth, minHeight] = window.getMinimumSize();
    window.setMinimumSize(600, 600);
    window.setSize(700, 700);
    return { width, height, minWidth, minHeight };
  });
  try {
    await expand.click();
    const sheet = page.getByRole("dialog").filter({ has: page.locator("nav.eva-navigation") });
    await sheet.locator(".eva-masthead__name", { hasText: "Sliver Desktop" }).waitFor();
    await assertEvaSidebarTransparency(sheet.locator(".sidebar__mobile.app-sidebar"));
    assert.equal(await sheet.locator(".eva-masthead img").count(), 0);
    await sheet.getByRole("button", { name: "Settings", exact: true }).click();
    await sheet.waitFor({ state: "hidden" });
    await page.getByRole("heading", { name: "Settings", level: 1 }).waitFor();
  } finally {
    await native.evaluate((window, size) => {
      window.setMinimumSize(size.minWidth!, size.minHeight!);
      window.setSize(size.width!, size.height!);
    }, dimensions);
  }
  await page.locator('.eva-navigation__footer button[aria-current="page"][aria-label="Settings"]').waitFor();
}

async function openEditor(application: ElectronApplication, workspace: Page): Promise<Page> {
  const owner = await application.browserWindow(workspace);
  const ownerId = await owner.evaluate((window) => window.id);
  const [editor] = await Promise.all([
    application.waitForEvent("window"),
    application.evaluate(({ BrowserWindow, Menu }, id) => {
      const item = Menu.getApplicationMenu()?.getMenuItemById("text-editor.new");
      const window = BrowserWindow.fromId(id);
      if (!item || !window) throw new Error("Text editor menu action is unavailable");
      Reflect.apply(item.click, item, [item, window, {}]);
    }, ownerId),
  ]);
  editor.setDefaultTimeout(10_000);
  await editor.getByRole("heading", { name: "Untitled", exact: true }).waitFor();
  return editor;
}

async function assertOffline(application: ElectronApplication): Promise<void> {
  assert.equal(await application.evaluate(() => globalThis.__SLIVER_GUI_E2E_STATE__.configFactoryCalls), 0);
}
