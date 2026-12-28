import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { _electron as electron, type ElectronApplication, type Locator, type Page } from "playwright-core";
import type { SliverDesktopAPI } from "../shared/contracts.js";
import type { ChatFixtureControl } from "./chat-fixture.js";
import { CHAT_GENERAL_ID, CHAT_LOUNGE_ID } from "./chat-fixture.js";
import { cleanupOwnedApplication } from "./packaged-application-update-support.js";

const repositoryRoot = resolve(import.meta.dirname, "../../..");
const chatUrl = "sliver://app/index.html?surface=chat";

for (const style of ["classic", "eva"] as const) {
  test(`${style} sIRC window runs commands and owns its server connection`, { timeout: 90_000 }, async context => {
    const root = await mkdtemp(join(tmpdir(), "sliver-gui-sirc-"));
    const artifacts = join(repositoryRoot, "artifacts/chat");
    await Promise.all(["saved", "managed", "client", "user-data"].map(name => mkdir(join(root, name))));
    await mkdir(artifacts, { recursive: true });
    await writeFile(join(root, "client", "armories.json"), "[]", { mode: 0o600 });
    await writeFile(join(root, "saved", "chat.cfg"), JSON.stringify({
      operator: "chat-fixture", lhost: "127.0.0.1", lport: 31337,
      ca_certificate: "FAKE_CHAT_CA", certificate: "FAKE_CHAT_CERT",
      private_key: "FAKE_CHAT_KEY", token: "FAKE_TOKEN_M0_DO_NOT_RENDER",
    }), { mode: 0o600 });
    let application: ElectronApplication | undefined;
    const errors: string[] = [];
    try {
      application = await electron.launch({
        args: ["--enable-sandbox", join(repositoryRoot, ".e2e-dist/src/e2e/fake-main.js"),
          `--repository-root=${repositoryRoot}`, `--saved-config-directory=${join(root, "saved")}`,
          `--managed-config-directory=${join(root, "managed")}`, `--user-data-directory=${join(root, "user-data")}`,
          `--console-client-root-directory=${join(root, "client")}`, "--preferred-system-languages=en"],
        cwd: repositoryRoot, bypassCSP: false, timeout: 20_000,
        env: { ...process.env, SLIVER_GUI_E2E_INTERFACE_STYLE: style },
      });
      const ownedProcess = application.process();
      context.signal.addEventListener("abort", () => ownedProcess.kill("SIGKILL"), { once: true });
      const observe = (page: Page) => {
        page.setDefaultTimeout(10_000);
        page.on("pageerror", error => errors.push(error.message));
        page.on("console", message => { if (/Content Security Policy/iu.test(message.text())) errors.push(message.text()); });
      };
      application.on("window", observe);
      for (const page of application.windows()) observe(page);
      const workspace = await application.firstWindow();
      await workspace.getByRole("dialog", { name: "Saved configurations" }).getByRole("button", { name: "Connect", exact: true }).click();
      await workspace.getByRole("heading", { name: "Overview", exact: true }).waitFor();
      await workspace.getByRole("row", { name: "Chat", exact: true }).click();
      await workspace.getByRole("heading", { name: "Chat", exact: true }).waitFor();
      await verifyLogo(workspace.getByRole("button", { name: "sIRC", exact: true }).locator("img[data-sirc-logo]"));
      const workspaceDialogBefore = await workspaceDialogAppearance(workspace, style);
      const workspaceMenuBefore = await workspaceContextAppearance(workspace, style);
      const workspaceTooltipBefore = await workspaceTooltipAppearance(workspace, style);
      await workspace.getByRole("button", { name: "sIRC", exact: true }).click();
      let chat = await chatPage(application);
      await chat.emulateMedia({ reducedMotion: "reduce" });
      await chat.getByRole("main", { name: "sIRC chat window", exact: true }).waitFor();
      await chat.locator(style === "eva" ? 'html[data-interface-style="eva"]' : "html:not([data-interface-style])").waitFor({ state: "attached" });
      const native = await application.browserWindow(chat);
      await native.evaluate(window => window.setSize(1280, 900));
      const identity = await native.evaluate(window => {
        const preferences = (window.webContents as unknown as { getLastWebPreferences(): Record<string, unknown> }).getLastWebPreferences();
        return { id: window.id, parent: window.getParentWindow()?.id ?? null, modal: window.isModal(),
          contextIsolation: preferences["contextIsolation"], nodeIntegration: preferences["nodeIntegration"], sandbox: preferences["sandbox"], webSecurity: preferences["webSecurity"] };
      });
      assert.deepEqual({ ...identity, id: 0 }, { id: 0, parent: null, modal: false, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true });
      assert.equal(await workspace.getByRole("heading", { name: "Chat", exact: true }).isVisible(), true);
      await workspace.getByRole("button", { name: "sIRC", exact: true }).click();
      assert.equal((await application.windows().filter(page => !page.isClosed() && page.url() === chatUrl)).length, 1);
      assert.equal(await (await application.browserWindow(await chatPage(application))).evaluate(window => window.id), identity.id);

      const transcript = chat.getByRole("log", { name: "Chat transcript", exact: true });
      const message = transcript.getByText("Latest channel message", { exact: true });
      const composer = chat.getByRole("textbox", { name: "Message or command", exact: true });
      await verifyChatFont(message, 16);
      await verifyIconography(chat);
      await verifyToolsMenu(chat, style, "light", artifacts);
      await verifyDialogs(chat, style, "light", artifacts);
      await verifyTooltips(chat, style, "light", artifacts);
      assert.equal(await transcript.getByText("Earlier channel message", { exact: true }).count(), 0);
      await chat.getByRole("button", { name: "Load older messages", exact: true }).click();
      await transcript.getByText("Earlier channel message", { exact: true }).waitFor();
      await chat.getByRole("button", { name: "Options", exact: true }).click();
      const options = chat.getByRole("dialog", { name: "Options", exact: true });
      await options.getByRole("checkbox", { name: "Timestamps", exact: true }).uncheck();
      await options.getByRole("button", { name: "Done", exact: true }).click();
      assert.equal(await transcript.locator("time").count(), 0);
      await chat.getByRole("button", { name: "Options", exact: true }).click();
      await options.getByRole("checkbox", { name: "Timestamps", exact: true }).check();
      await options.getByRole("button", { name: "Done", exact: true }).click();
      await command(chat, "Window message from " + style);
      await transcript.getByText("Window message from " + style, { exact: true }).waitFor();
      await application.evaluate(() => (globalThis as unknown as { __SLIVER_GUI_CHAT_E2E_CONTROL__: ChatFixtureControl }).__SLIVER_GUI_CHAT_E2E_CONTROL__.failNextSend());
      await composer.fill("Retry this window message");
      await composer.press("Enter");
      await chat.getByText(/Fixture send failed/u).first().waitFor();
      assert.equal(await composer.inputValue(), "Retry this window message");
      await composer.press("Enter");
      await transcript.getByText("Retry this window message", { exact: true }).waitFor();
      await composer.fill("/unsupported-command");
      await composer.press("Enter");
      await chat.getByText(/Unknown command \/unsupported-command/u).first().waitFor();
      assert.equal(await composer.inputValue(), "/unsupported-command");
      assert.equal((await fixtureHistory(application, { channelId: CHAT_GENERAL_ID })).some(event => event.Body === "/unsupported-command"), false);
      await command(chat, "/me waves from the window");
      const action = await fixtureHistory(application, { channelId: CHAT_GENERAL_ID });
      assert.equal(action.at(-1)?.Body, "waves from the window");
      assert.equal(action.at(-1)?.MessageKind, 2);
      const timeline = await transcript.innerText();
      assert.ok(timeline.indexOf("Unknown command /unsupported-command") >= 0);
      assert.ok(timeline.indexOf("Unknown command /unsupported-command") < timeline.indexOf("waves from the window"), "local command output must precede later server events");
      await application.evaluate(() => (globalThis as unknown as { __SLIVER_GUI_CHAT_E2E_CONTROL__: ChatFixtureControl }).__SLIVER_GUI_CHAT_E2E_CONTROL__.incoming("Live sIRC update", undefined, true));
      await transcript.getByText("Live sIRC update", { exact: true }).waitFor();
      assert.equal(await transcript.getByText("Live sIRC update", { exact: true }).count(), 1);
      await verifyContextMenus(chat, style, "light", artifacts);
      await command(chat, "/notice alice Window notice");
      const notice = await fixtureHistory(application, { operatorName: "alice" });
      assert.equal(notice.at(-1)?.Body, "Window notice");
      assert.equal(notice.at(-1)?.MessageKind, 1);
      await command(chat, "/query alice");
      await transcript.getByText("Private hello from alice", { exact: true }).waitFor();
      assert.equal(await transcript.getByText("Live sIRC update", { exact: true }).count(), 0);
      await command(chat, "Window private reply");
      await transcript.getByText("Window private reply", { exact: true }).waitFor();
      await command(chat, "/join #lounge");
      await command(chat, "Joined from sIRC");
      assert.equal((await fixtureHistory(application, { channelId: CHAT_LOUNGE_ID })).at(-1)?.Body, "Joined from sIRC");
      await command(chat, "/part #lounge Done chatting");
      await command(chat, "/create #sirc-room private");
      await command(chat, "Created from the sIRC command line");
      await transcript.getByText("Created from the sIRC command line", { exact: true }).waitFor();
      await command(chat, "/join #general");
      await command(chat, "/topic #general Window topic");
      await command(chat, "/mode #general +m");
      await command(chat, "/away Reviewing messages");
      await command(chat, "/whois chat-fixture");
      await command(chat, "/away");
      await command(chat, "/mode #general +v alice");
      await command(chat, "/invite bob #general");
      await command(chat, "/ban #general bob Fixture ban");
      await command(chat, "/bans #general");
      await transcript.getByText(/bob \(chat-fixture: Fixture ban\)/u).waitFor();
      await chat.getByTitle("Channel properties", { exact: true }).click();
      const properties = chat.getByRole("dialog", { name: "Channel properties", exact: true });
      await properties.getByRole("textbox", { name: "Operator name", exact: true }).fill("bob");
      await properties.getByRole("button", { name: "Unban", exact: true }).click();
      await properties.getByRole("textbox", { name: "Topic", exact: true }).fill("Updated in channel properties");
      await properties.getByRole("button", { name: "Save", exact: true }).click();
      await properties.waitFor({ state: "hidden" });
      await chat.getByTitle("Channel properties", { exact: true }).filter({ hasText: "Topic: Updated in channel properties" }).waitFor();
      await command(chat, "/bans #general");
      await transcript.getByText(/#general ban list: empty/u).waitFor();
      await command(chat, "/search Window message");
      await verifyChatFont(chat.locator(".sirc-search-results").getByText("Window message from " + style, { exact: true }), 16);
      await chat.getByRole("button", { name: "New query", exact: true }).click();
      const query = chat.getByRole("dialog", { name: "New query", exact: true });
      await query.getByRole("textbox", { name: "Operator name", exact: true }).fill("bob");
      await query.getByRole("button", { name: "Open", exact: true }).click();
      await command(chat, "Query from the dialog");
      await transcript.getByText("Query from the dialog", { exact: true }).waitFor();
      await command(chat, "/query alice");
      await command(chat, "/close");
      const tree = chat.getByRole("navigation", { name: "Server and conversations", exact: true });
      const tabs = chat.getByRole("tablist", { name: "Open windows", exact: true });
      assert.equal(await tree.getByRole("button", { name: /^alice(?: \(\d+\))?$/u }).count(), 0);
      assert.equal(await tabs.getByRole("tab", { name: /^alice(?: \(\d+\))?$/u }).count(), 0);
      await application.evaluate(() => (globalThis as unknown as { __SLIVER_GUI_CHAT_E2E_CONTROL__: ChatFixtureControl }).__SLIVER_GUI_CHAT_E2E_CONTROL__.incoming("A new message reopens the private query", { operatorName: "alice" }));
      await tabs.getByRole("tab", { name: /^alice(?: \(\d+\))?$/u }).click();
      await transcript.getByText("A new message reopens the private query", { exact: true }).waitFor();
      await command(chat, "/join #general");
      await transcript.getByText("Window message from " + style, { exact: true }).waitFor();
      await transcript.evaluate(element => { element.scrollTop = element.scrollHeight; });
      await native.evaluate(window => window.setSize(960, 700));
      await chat.waitForFunction(() => {
        const document = (globalThis as unknown as { document: { querySelector(selector: string): { scrollHeight: number; scrollTop: number; clientHeight: number } | null } }).document;
        const log = document.querySelector('[aria-label="Chat transcript"]');
        return !!log && log.scrollHeight - log.scrollTop - log.clientHeight < 8;
      });
      await native.evaluate(window => window.setSize(1280, 900));
      await command(chat, "/clear");
      assert.equal(await transcript.getByText("Window message from " + style, { exact: true }).count(), 0);
      assert.equal(await chat.getByRole("button", { name: "Load older messages", exact: true }).count(), 0);
      await application.evaluate(() => (globalThis as unknown as { __SLIVER_GUI_CHAT_E2E_CONTROL__: ChatFixtureControl }).__SLIVER_GUI_CHAT_E2E_CONTROL__.incoming("The channel is ready. Welcome back!"));
      await command(chat, "Connected from the dedicated chat window.");
      await command(chat, "/me reviews the channel topic");
      await application.evaluate(() => (globalThis as unknown as { __SLIVER_GUI_CHAT_E2E_CONTROL__: ChatFixtureControl }).__SLIVER_GUI_CHAT_E2E_CONTROL__.incoming("History, private queries and channel tools are available."));
      await transcript.getByText("History, private queries and channel tools are available.", { exact: true }).waitFor();
      await composer.fill("Thanks, alice! See you in #lounge :)");
      await verifyChatFont(composer, 16);
      await chat.screenshot({ path: join(artifacts, style + "-sirc.png"), animations: "disabled" });
      await native.evaluate(window => window.setSize(960, 700));
      assert.ok(await chat.locator(".sirc-client").evaluate(element => element.scrollWidth <= element.clientWidth));
      await chat.screenshot({ path: join(artifacts, style + "-sirc-compact.png"), animations: "disabled" });
      await native.evaluate(window => window.setSize(1280, 900));
      await chat.getByRole("button", { name: "Options", exact: true }).click();
      await options.getByRole("checkbox", { name: "Dark background", exact: true }).check();
      await verifyDialogAppearance(options, "dark");
      assert.equal(await options.isVisible(), true, "changing the palette must update the open Options dialog");
      await options.getByRole("button", { name: "Done", exact: true }).click();
      assert.equal(await chat.locator(".sirc-client").getAttribute("data-dark"), "true");
      await verifyIconography(chat);
      await verifyToolsMenu(chat, style, "dark", artifacts);
      await chat.screenshot({ path: join(artifacts, style + "-sirc-dark.png"), animations: "disabled" });
      await composer.clear();
      await verifyDialogs(chat, style, "dark", artifacts);
      await verifyContextMenus(chat, style, "dark", artifacts);
      await verifyTooltips(chat, style, "dark", artifacts);
      assert.deepEqual(await workspaceDialogAppearance(workspace, style), workspaceDialogBefore, "sIRC dialogs must not change workspace modal appearance");
      assert.deepEqual(await workspaceContextAppearance(workspace, style), workspaceMenuBefore, "sIRC context menus must not change workspace menu appearance");
      assert.deepEqual(await workspaceTooltipAppearance(workspace, style), workspaceTooltipBefore, "sIRC tooltips must not change workspace tooltip appearance");
      await chat.bringToFront();

      await composer.fill("Checking the largest font size");
      await chat.getByRole("button", { name: "Options", exact: true }).click();
      const fontSize = options.getByRole("slider", { name: "Font size", exact: true });
      await fontSize.press("End");
      await options.getByRole("button", { name: "Done", exact: true }).click();
      await verifyChatFont(composer, 22);
      await chat.getByRole("button", { name: "Options", exact: true }).click();
      await fontSize.fill("13");
      await options.getByRole("button", { name: "Done", exact: true }).click();
      const closed = chat.waitForEvent("close");
      await chat.getByRole("textbox", { name: "Message or command", exact: true }).fill("/quit");
      await Promise.all([closed, chat.getByRole("textbox", { name: "Message or command", exact: true }).press("Enter").catch(error => {
        if (!chat.isClosed()) throw error;
      })]);
      await workspace.getByRole("button", { name: "sIRC", exact: true }).click();
      chat = await chatPage(application);
      await verifyChatFont(chat.getByRole("log", { name: "Chat transcript", exact: true }).getByText("Window message from " + style, { exact: true }), 13);
      await verifyChatFont(chat.getByRole("textbox", { name: "Message or command", exact: true }), 13);
      assert.equal(await chat.locator(".sirc-client").getAttribute("data-dark"), "true", "appearance preference must survive reopening the window");
      const staleInput = await chat.evaluate(async channelId => {
        const api = (globalThis as unknown as { sliver: SliverDesktopAPI }).sliver;
        const snapshot = await api.getSnapshot();
        if (!snapshot.connection.epoch || !snapshot.connection.incarnation) throw new Error("Expected the chat connection");
        return { connectionEpoch: snapshot.connection.epoch, connectionIncarnation: snapshot.connection.incarnation, target: { channelId }, body: "Stale request" };
      }, CHAT_GENERAL_ID);
      const disconnects = await application.evaluate(() => (globalThis as unknown as { __SLIVER_GUI_E2E_STATE__: { disconnects: number } }).__SLIVER_GUI_E2E_STATE__.disconnects);
      await workspace.evaluate(() => (globalThis as unknown as { sliver: SliverDesktopAPI }).sliver.disconnect());
      await command(chat, "Chat owns the remaining connection");
      await chat.getByRole("log", { name: "Chat transcript", exact: true }).getByText("Chat owns the remaining connection", { exact: true }).waitFor();
      assert.equal(await application.evaluate(() => (globalThis as unknown as { __SLIVER_GUI_E2E_STATE__: { disconnects: number } }).__SLIVER_GUI_E2E_STATE__.disconnects), disconnects);
      await chat.evaluate(() => (globalThis as unknown as { sliver: SliverDesktopAPI }).sliver.disconnect());
      await chat.getByText(/Disconnected\. Open sIRC/u).waitFor();
      await verifyLogo(chat.locator("img[data-sirc-logo]"));
      const staleResult = await chat.evaluate(input => (globalThis as unknown as { sliver: SliverDesktopAPI }).sliver.chatSend(input), staleInput);
      assert.equal(staleResult.ok, false);
      assert.equal(await chat.getByText("Chat owns the remaining connection", { exact: true }).count(), 0);
      const calls = await application.evaluate(() => (globalThis as unknown as { __SLIVER_GUI_E2E_STATE__: { methods: string[] } }).__SLIVER_GUI_E2E_STATE__.methods);
      for (const method of ["chatOpen", "chatSendMessage", "chatGetHistory", "chatCreateChannel", "chatPartChannel", "chatUpdateChannel", "chatSetMemberRole", "chatInvite", "chatBan", "chatUnban", "chatListBans", "chatSetAway", "chatGetPresence", "chatSearch"]) assert.ok(calls.includes(method), method + " must cross the main/client boundary");
      assert.deepEqual(errors, []);
    } catch (error) {
      if (application) for (const [index, page] of application.windows().filter(page => !page.isClosed()).entries()) {
        await page.screenshot({ path: join(artifacts, `${style}-sirc-failure-${index}.png`), animations: "disabled" });
        await writeFile(join(artifacts, `${style}-sirc-failure-${index}.txt`), await page.locator("body").ariaSnapshot());
      }
      throw error;
    } finally {
      if (application) await cleanupOwnedApplication(application, "sIRC E2E", 5000);
      await rm(root, { recursive: true, force: true });
    }
  });
}

async function chatPage(application: ElectronApplication): Promise<Page> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const page = application.windows().find(page => !page.isClosed() && page.url() === chatUrl);
    if (page) return page;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error("Timed out waiting for the sIRC chat window");
}

async function verifyLogo(logo: Locator): Promise<void> {
  await logo.waitFor();
  const image = await logo.evaluate(async element => {
    const raster = element as unknown as { decode(): Promise<void>; complete: boolean; naturalWidth: number; naturalHeight: number; alt: string };
    await raster.decode();
    const bounds = element.getBoundingClientRect();
    return { complete: raster.complete, width: raster.naturalWidth, height: raster.naturalHeight,
      renderedWidth: bounds.width, renderedHeight: bounds.height, alt: raster.alt, hidden: element.getAttribute("aria-hidden") };
  });
  assert.equal(image.complete, true);
  assert.ok(image.width > 0 && image.height > 0, "the local sIRC logo must decode");
  assert.ok(image.renderedWidth >= 16 && image.renderedWidth <= 160 && image.renderedHeight >= 16 && image.renderedHeight <= 160, "the logo must remain bounded in its UI context");
  assert.equal(image.alt, "");
  assert.equal(image.hidden, "true");
}

async function verifyChatFont(locator: Locator, size: number): Promise<void> {
  const appearance = await locator.evaluate(async element => {
    const document = element.ownerDocument;
    const style = document.defaultView!.getComputedStyle(element);
    const family = style.fontFamily.split(",")[0]!.trim().replace(/^["']|["']$/gu, "");
    const faces = await document.fonts.load(`${style.fontSize} "${family}"`, "Hello ->");
    return {
      family, size: style.fontSize, ligatures: style.fontVariantLigatures,
      loaded: faces.some((face: { status: string }) => face.status === "loaded"),
      clipped: element.matches("textarea") && element.scrollHeight > element.clientHeight,
    };
  });
  assert.deepEqual(appearance, { family: "Fixedsys", size: `${size}px`, ligatures: "none", loaded: true, clipped: false });
}

async function verifyIconography(page: Page): Promise<void> {
  await verifyLogo(page.locator(".sirc-menubar img[data-sirc-logo]"));
  const toolbar = page.getByRole("toolbar", { name: "sIRC toolbar", exact: true });
  const icons = {
    "Connection information": "connection", "Options": "options", "Channels list": "channels", "Join channel": "join",
    "New query": "query", "Search messages": "search", "Set away message": "away", "Treebar": "tree",
    "Nickname list": "users", "Refresh": "refresh", "Command reference": "help",
  };
  assert.equal(await toolbar.getByRole("button").count(), Object.keys(icons).length);
  for (const [label, name] of Object.entries(icons)) {
    const icon = toolbar.getByRole("button", { name: label, exact: true }).locator("svg[data-sirc-icon]");
    assert.equal(await icon.count(), 1, `${label} must have one semantic SVG icon`);
    const appearance = await icon.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      return { name: element.getAttribute("data-sirc-icon"), hidden: element.getAttribute("aria-hidden"),
        focusable: element.getAttribute("focusable"), viewBox: element.getAttribute("viewBox"), width: bounds.width, height: bounds.height };
    });
    assert.equal(appearance.name, name);
    assert.equal(appearance.hidden, "true");
    assert.equal(appearance.focusable, "false");
    assert.equal(appearance.viewBox, "0 0 24 24");
    assert.ok(appearance.width >= 12 && appearance.width <= 28 && appearance.height >= 12 && appearance.height <= 28, `${label} must render a compact visible SVG`);
  }
}

async function command(page: Page, input: string): Promise<void> {
  const composer = page.getByRole("textbox", { name: "Message or command", exact: true });
  await composer.fill(input);
  await composer.press("Enter");
  await page.waitForFunction(() => {
    const document = (globalThis as unknown as { document: { querySelector(selector: string): { value: string } | null } }).document;
    return document.querySelector('[aria-label="Message or command"]')?.value === "";
  });
}

async function fixtureHistory(application: ElectronApplication, target: { channelId: string } | { operatorName: string }) {
  return application.evaluate((_electron, target) => (globalThis as unknown as { __SLIVER_GUI_CHAT_E2E_CONTROL__: ChatFixtureControl }).__SLIVER_GUI_CHAT_E2E_CONTROL__.history(target), target);
}

async function tooltipAppearance(tooltip: Locator) {
  await tooltip.waitFor();
  await tooltip.evaluate(async element => {
    await Promise.all(element.getAnimations().map((animation: { finished: Promise<unknown> }) => animation.finished.catch(() => undefined)));
  });
  return tooltip.evaluate(element => {
    const style = element.ownerDocument.defaultView!.getComputedStyle(element);
    return { sirc: element.classList.contains("sirc-tooltip"), dark: element.getAttribute("data-dark"),
      token: style.getPropertyValue("--sirc-face").trim(), background: style.backgroundColor, color: style.color,
      borderColor: style.borderTopColor, borderWidth: style.borderTopWidth, radius: style.borderTopLeftRadius,
      font: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight, lineHeight: style.lineHeight,
      textTransform: style.textTransform, height: element.getBoundingClientRect().height };
  });
}

async function workspaceTooltipAppearance(page: Page, shell: "classic" | "eva") {
  await page.bringToFront();
  await page.getByRole("button", { name: "sIRC", exact: true }).focus();
  await page.keyboard.press("Tab");
  const tooltip = page.getByRole("tooltip", { name: "New message", exact: true });
  const appearance = await tooltipAppearance(tooltip);
  assert.equal(appearance.sirc, false);
  assert.equal(appearance.token, "");
  assert.doesNotMatch(appearance.font, /^Tahoma(?:,|$)/u);
  if (shell === "eva") {
    assert.match(appearance.font, /Eva Share Tech Mono/u);
    assert.equal(appearance.background, "rgb(11, 6, 7)");
    assert.equal(appearance.borderColor, "rgb(240, 135, 36)");
  } else assert.ok(parseFloat(appearance.radius) > 2);
  await page.keyboard.press("Escape");
  await tooltip.waitFor({ state: "hidden" });
  await page.getByRole("searchbox", { name: "Search conversations", exact: true }).focus();
  return appearance;
}

async function verifyTooltips(page: Page, shell: "classic" | "eva", palette: "light" | "dark", artifacts: string): Promise<void> {
  await page.bringToFront();
  // Establish pointer modality before entering a trigger after keyboard commands.
  await page.mouse.move(1, 1);
  for (const label of ["New query", "Close conversation"]) {
    const trigger = page.getByRole("button", { name: label, exact: true });
    const tooltip = page.getByRole("tooltip", { name: label, exact: true });
    await trigger.hover();
    const appearance = await tooltipAppearance(tooltip);
    assert.equal(appearance.sirc, true);
    assert.equal(appearance.dark, String(palette === "dark"));
    assert.equal(appearance.background, palette === "light" ? "rgb(239, 239, 239)" : "rgb(37, 39, 43)");
    assert.equal(appearance.color, palette === "light" ? "rgb(22, 22, 22)" : "rgb(232, 232, 232)");
    assert.equal(appearance.borderColor, palette === "light" ? "rgb(162, 162, 162)" : "rgb(85, 85, 85)");
    assert.equal(appearance.borderWidth, "1px");
    assert.match(appearance.font, /^Tahoma(?:,|$)/u);
    assert.equal(appearance.fontSize, "12px");
    assert.equal(appearance.fontWeight, "400");
    assert.equal(appearance.lineHeight, "16.8px");
    assert.equal(appearance.textTransform, "none");
    assert.ok(appearance.height >= 23 && appearance.height <= 32);
    assert.ok(parseFloat(appearance.radius) <= 2);
    assert.ok((await trigger.getAttribute("aria-describedby"))?.split(" ").includes((await tooltip.getAttribute("id"))!));
    if (label === "New query") await page.screenshot({ path: join(artifacts, `${shell}-sirc-tooltip-${palette}.png`), animations: "disabled" });
    await page.mouse.move(1, 1);
    await tooltip.waitFor({ state: "hidden" });
  }
  await page.getByRole("button", { name: "Join channel", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  const query = page.getByRole("button", { name: "New query", exact: true });
  const tooltip = page.getByRole("tooltip", { name: "New query", exact: true });
  await tooltip.waitFor();
  assert.equal(await query.evaluate(element => element.ownerDocument.activeElement === element), true);
  assert.ok((await query.getAttribute("aria-describedby"))?.split(" ").includes((await tooltip.getAttribute("id"))!));
  await page.keyboard.press("Escape");
  await tooltip.waitFor({ state: "hidden" });
  await page.getByRole("textbox", { name: "Message or command", exact: true }).focus();
}

async function workspaceContextAppearance(page: Page, shell: "classic" | "eva") {
  const input = page.getByRole("searchbox", { name: "Search conversations", exact: true });
  await input.fill("Workspace menu fixture");
  await input.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Application context menu", exact: true });
  await menu.waitFor();
  await page.keyboard.press("Home");
  const appearance = await menu.evaluate(menu => {
    const view = menu.ownerDocument.defaultView!;
    const popup = menu.closest(".context-menu__popover")!;
    const item = menu.querySelector('[role="menuitem"]')!;
    const surface = view.getComputedStyle(popup);
    const text = view.getComputedStyle(item);
    return { sirc: popup.classList.contains("sirc-context-menu"), token: surface.getPropertyValue("--sirc-face").trim(),
      background: surface.backgroundColor, radius: surface.borderRadius, font: text.fontFamily, fontSize: text.fontSize };
  });
  assert.equal(appearance.sirc, false);
  assert.equal(appearance.token, "");
  assert.doesNotMatch(appearance.font, /^Tahoma(?:,|$)/u);
  if (shell === "eva") assert.match(appearance.font, /Eva Barlow Condensed/u);
  else assert.ok(parseFloat(appearance.radius) > 2, "Classic retains its rounded context menu");
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  await input.fill("");
  return appearance;
}

async function verifyContextMenus(page: Page, shell: "classic" | "eva", palette: "light" | "dark", artifacts: string): Promise<void> {
  const menu = page.getByRole("menu", { name: "Application context menu", exact: true });
  const transcript = page.getByRole("log", { name: "Chat transcript", exact: true });
  await transcript.click({ button: "right", position: { x: 200, y: 100 } });
  await menu.waitFor();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  assert.equal(await menu.getByRole("menuitem", { name: "Search messages", exact: true }).evaluate(item => item === item.ownerDocument.activeElement), true);
  await verifyMenuAppearance(menu, palette);
  await page.screenshot({ path: join(artifacts, `${shell}-sirc-context-${palette}.png`), animations: "disabled" });
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });

  const nicklist = page.getByRole("complementary", { name: "Nickname list", exact: true });
  await nicklist.getByRole("button", { name: "~chat-fixture", exact: true }).click();
  const previousWhois = await transcript.getByText(/\* alice is online/u).count();
  await nicklist.getByRole("button", { name: /^[+@~]?alice$/u }).click({ button: "right" });
  await menu.waitFor();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await verifyMenuAppearance(menu, palette);
  await menu.getByRole("menuitem", { name: "Whois", exact: true }).press("Enter");
  await menu.waitFor({ state: "hidden" });
  await waitUntil(async () => await transcript.getByText(/\* alice is online/u).count() === previousWhois + 1, "right-click actions must use the clicked nickname");

  for (const inDialog of [false, true]) {
    if (inDialog) await page.getByRole("button", { name: "New query", exact: true }).click();
    const input = inDialog ? page.getByRole("dialog", { name: "New query", exact: true }).getByRole("textbox", { name: "Operator name", exact: true }) : page.getByRole("textbox", { name: "Message or command", exact: true });
    const original = await input.inputValue();
    const value = "Native sIRC edit selection";
    await input.fill(value);
    await input.click({ button: "right", position: { x: 24, y: 8 } });
    await menu.waitFor();
    await page.keyboard.press("Home");
    await verifyMenuAppearance(menu, palette);
    await menu.getByRole("menuitem", { name: "Select All", exact: true }).click();
    await menu.waitFor({ state: "hidden" });
    await waitUntil(() => input.evaluate(input => input.selectionStart === 0 && input.selectionEnd === input.value.length && input.ownerDocument.activeElement === input), "Select All must select the original edit field");
    await input.click({ button: "right", position: { x: 24, y: 8 } });
    assert.notEqual(await menu.getByRole("menuitem", { name: "Copy", exact: true }).getAttribute("aria-disabled"), "true");
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    await input.fill(original);
    if (inDialog) {
      await page.keyboard.press("Escape");
      await page.getByRole("dialog", { name: "New query", exact: true }).waitFor({ state: "hidden" });
    }
  }
}

async function waitUntil(condition: () => Promise<boolean>, message: string): Promise<void> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

async function workspaceDialogAppearance(page: Page, shell: "classic" | "eva") {
  await page.getByRole("button", { name: "New message", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New message", exact: true });
  await dialog.getByRole("textbox", { name: "Operator name", exact: true }).fill("alice");
  await page.mouse.move(1, 1);
  await settleDialog(dialog);
  const appearance = await dialog.evaluate(dialog => {
    const view = dialog.ownerDocument.defaultView!;
    return {
      sirc: !!dialog.closest(".sirc-modal"),
      sircToken: view.getComputedStyle(dialog).getPropertyValue("--sirc-face").trim(),
      styles: [dialog, dialog.querySelector(".modal__heading")!, dialog.querySelector("input")!, ...dialog.querySelectorAll(".modal__footer button")].map(element => {
        const style = view.getComputedStyle(element);
        return { background: style.backgroundColor, color: style.color, font: style.fontFamily, fontSize: style.fontSize,
          border: style.borderColor, radius: style.borderRadius, transform: style.textTransform };
      }),
    };
  });
  assert.equal(appearance.sirc, false);
  assert.equal(appearance.sircToken, "");
  assert.doesNotMatch(appearance.styles[1]!.font, /^Tahoma(?:,|$)/u, "workspace dialogs must retain their application typography");
  if (shell === "eva") {
    assert.equal(appearance.styles[0]!.background, "rgb(11, 6, 7)");
    assert.equal(appearance.styles[0]!.border, "rgb(240, 135, 36)");
    assert.match(appearance.styles[1]!.font, /Eva Barlow Condensed/u);
  } else {
    assert.ok(parseFloat(appearance.styles[0]!.radius) > 3, "Classic workspace dialogs retain their rounded surface");
  }
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  return appearance;
}

async function settleDialog(dialog: Locator): Promise<void> {
  await dialog.waitFor();
  await dialog.evaluate(async dialog => {
    const overlay = dialog.closest(".modal__backdrop") ?? dialog;
    await Promise.all(overlay.getAnimations({ subtree: true }).map((animation: { finished: Promise<unknown> }) => animation.finished.catch(() => undefined)));
  });
}

async function verifyDialogs(page: Page, shell: "classic" | "eva", palette: "light" | "dark", artifacts: string): Promise<void> {
  for (const title of ["Join channel", "Search messages", "Set away message", "Options", "Channel properties", "Command reference", "About"]) {
    if (title === "About") {
      await page.getByRole("button", { name: "Help", exact: true }).focus();
      await page.getByRole("button", { name: "Help", exact: true }).press("ArrowDown");
      await page.getByRole("menu", { name: "Help", exact: true }).getByRole("menuitem", { name: title, exact: true }).click();
    } else if (title === "Channel properties") {
      await page.getByTitle(title, { exact: true }).click();
    } else {
      await page.getByRole("button", { name: title, exact: true }).click();
    }
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    await page.mouse.move(1, 1);
    await verifyDialogAppearance(dialog, palette);
    if (title === "Command reference") await page.screenshot({ path: join(artifacts, `${shell}-sirc-help-${palette}.png`), animations: "disabled" });
    if (title === "About") {
      await verifyLogo(dialog.locator("img[data-sirc-logo]"));
      await page.screenshot({ path: join(artifacts, `${shell}-sirc-about-${palette}.png`), animations: "disabled" });
    }
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  }
  const trigger = page.getByRole("button", { name: "New query", exact: true });
  await trigger.click();
  const query = page.getByRole("dialog", { name: "New query", exact: true });
  const operator = query.getByRole("textbox", { name: "Operator name", exact: true });
  await operator.fill("alice");
  await page.mouse.move(1, 1);
  await verifyDialogAppearance(query, palette);
  await page.screenshot({ path: join(artifacts, `${shell}-sirc-query-${palette}.png`), animations: "disabled" });
  for (const key of ["Shift+Tab", "Tab", "Tab", "Tab", "Tab", "Tab"]) {
    await page.keyboard.press(key);
    assert.equal(await query.evaluate(dialog => dialog.contains(dialog.ownerDocument.activeElement)), true, "Tab and Shift+Tab must remain inside the dialog");
  }
  await page.keyboard.press("Escape");
  await query.waitFor({ state: "hidden" });
  await trigger.waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const document = (globalThis as unknown as { document: { activeElement: { getAttribute(name: string): string | null } | null } }).document;
    return document.activeElement?.getAttribute("aria-label") === "New query";
  });
  await trigger.click();
  await operator.fill("alice");
  await operator.press("Enter");
  await query.waitFor({ state: "hidden" });
  await page.getByRole("tab", { name: /^alice(?: \(\d+\))?$/u }).waitFor();
  await page.getByRole("log", { name: "Chat transcript", exact: true }).getByText("Private hello from alice", { exact: true }).waitFor();
  await command(page, "/join #general");
}

async function verifyDialogAppearance(dialog: Locator, palette: "light" | "dark"): Promise<void> {
  await settleDialog(dialog);
  const appearance = await dialog.evaluate(dialog => {
    const view = dialog.ownerDocument.defaultView!;
    const styles = (element: typeof dialog) => {
      const style = view.getComputedStyle(element);
      return { background: style.backgroundColor, color: style.color, font: style.fontFamily,
        fontSize: style.fontSize, fontWeight: style.fontWeight, textTransform: style.textTransform,
        borderWidth: style.borderTopWidth, borderColor: style.borderTopColor, radius: style.borderTopLeftRadius,
        height: element.getBoundingClientRect().height, backdropFilter: style.backdropFilter,
        disabled: element.matches(':disabled, [aria-disabled="true"], [data-disabled="true"]') };
    };
    const overlay = dialog.closest(".sirc-modal")!;
    const bounds = dialog.getBoundingClientRect();
    return { dark: overlay.getAttribute("data-dark"), surface: styles(dialog), backdrop: styles(overlay),
      header: styles(dialog.querySelector(".modal__header")!), heading: styles(dialog.querySelector(".modal__heading")!),
      scrollbar: view.getComputedStyle(dialog.querySelector(".modal__body")!).scrollbarColor,
      fields: [...dialog.querySelectorAll('input:not([type="checkbox"]):not([type="range"])')].map(styles),
      buttons: [...dialog.querySelectorAll(".modal__footer button")].map(styles),
      withinViewport: bounds.left >= 0 && bounds.top >= 0 && bounds.right <= view.innerWidth && bounds.bottom <= view.innerHeight,
    };
  });
  const ink = palette === "light" ? "rgb(22, 22, 22)" : "rgb(232, 232, 232)";
  const face = palette === "light" ? "rgb(239, 239, 239)" : "rgb(37, 39, 43)";
  assert.equal(appearance.dark, String(palette === "dark"));
  assert.equal(appearance.surface.background, face);
  assert.equal(appearance.surface.color, ink);
  assert.equal(appearance.surface.borderWidth, "1px");
  assert.equal(appearance.surface.borderColor, palette === "light" ? "rgb(162, 162, 162)" : "rgb(85, 85, 85)");
  assert.ok(parseFloat(appearance.surface.radius) <= 3);
  assert.match(appearance.surface.font, /^Tahoma(?:,|$)/u);
  assert.equal(appearance.heading.fontSize, "13px");
  assert.equal(appearance.heading.fontWeight, "700");
  assert.equal(appearance.heading.color, ink);
  assert.match(appearance.heading.font, /^Tahoma(?:,|$)/u);
  assert.equal(appearance.heading.textTransform, "none");
  assert.equal(appearance.header.background, palette === "light" ? "rgb(225, 232, 240)" : "rgb(48, 58, 71)");
  assert.equal(appearance.backdrop.backdropFilter, "none");
  assert.equal(appearance.backdrop.background, palette === "light" ? "rgba(0, 0, 0, 0.22)" : "rgba(0, 0, 0, 0.4)");
  if (appearance.scrollbar) assert.equal(appearance.scrollbar, `${palette === "light" ? "rgb(162, 162, 162)" : "rgb(85, 85, 85)"} rgba(0, 0, 0, 0)`);
  assert.equal(appearance.withinViewport, true, "dialog must fit inside its window");
  for (const field of appearance.fields) {
    assert.equal(field.background, palette === "light" ? "rgb(255, 255, 255)" : "rgb(22, 24, 27)");
    assert.equal(field.color, ink);
    assert.match(field.font, /^Tahoma(?:,|$)/u);
    assert.ok(parseFloat(field.fontSize) >= 12 && parseFloat(field.fontSize) <= 13);
    assert.ok(field.height >= 25 && field.height <= 32, `compact field height: ${field.height}`);
    assert.ok(parseFloat(field.radius) <= 2);
  }
  for (const button of appearance.buttons) {
    assert.equal(button.background, face);
    assert.equal(button.color, button.disabled ? (palette === "light" ? "rgb(102, 102, 102)" : "rgb(170, 170, 170)") : ink);
    assert.match(button.font, /^Tahoma(?:,|$)/u);
    assert.equal(button.fontSize, "12px");
    assert.equal(button.textTransform, "none");
    assert.ok(button.height >= 25 && button.height <= 32, `compact button height: ${button.height}`);
    assert.ok(parseFloat(button.radius) <= 2);
  }
}

async function verifyToolsMenu(page: Page, shell: "classic" | "eva", palette: "light" | "dark", artifacts: string): Promise<void> {
  const trigger = page.getByRole("button", { name: "Tools", exact: true });
  await trigger.focus();
  await trigger.press("ArrowDown");
  const menu = page.getByRole("menu", { name: "Tools", exact: true });
  await menu.waitFor();
  const first = menu.getByRole("menuitem", { name: "Channels list", exact: true });
  await first.waitFor();
  await page.keyboard.press("ArrowDown");
  const search = menu.getByRole("menuitem", { name: "Search messages", exact: true });
  await page.waitForFunction(() => {
    const document = (globalThis as unknown as { document: { activeElement: { textContent: string | null } | null } }).document;
    return document.activeElement?.textContent?.trim() === "Search messages";
  });
  await verifyMenuAppearance(menu, palette);
  await page.screenshot({ path: join(artifacts, `${shell}-sirc-tools-${palette}.png`), animations: "disabled" });
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  await page.waitForFunction(() => {
    const document = (globalThis as unknown as { document: { activeElement: { textContent: string | null } | null } }).document;
    return document.activeElement?.textContent?.trim() === "Tools";
  });
  await trigger.click();
  await menu.getByRole("menuitem", { name: "Options", exact: true }).click();
  const options = page.getByRole("dialog", { name: "Options", exact: true });
  await options.waitFor();
  await options.getByRole("button", { name: "Done", exact: true }).click();
  await options.waitFor({ state: "hidden" });
  assert.equal(await search.count(), 0);
}

async function verifyMenuAppearance(menu: Locator, palette: "light" | "dark"): Promise<void> {
  await menu.evaluate(async menu => {
    const popup = menu.closest(".dropdown__popover, .context-menu__popover") ?? menu;
    await Promise.all(popup.getAnimations({ subtree: true }).map((animation: { finished: Promise<unknown> }) => animation.finished.catch(() => undefined)));
  });
  const appearance = await menu.evaluate(menu => {
    const view = menu.ownerDocument.defaultView!;
    const popup = menu.closest(".dropdown__popover, .context-menu__popover")!;
    const items = [...menu.querySelectorAll('[role="menuitem"]')];
    const unselected = items.find(item => item !== menu.ownerDocument.activeElement && !item.matches('[data-disabled="true"], [aria-disabled="true"]'))!;
    const label = unselected.querySelector('[data-slot="label"], .label') ?? unselected;
    const focused = items.find(item => item === menu.ownerDocument.activeElement)!;
    const surface = view.getComputedStyle(popup);
    const text = view.getComputedStyle(label);
    const selected = view.getComputedStyle(focused);
    const selectedLabel = view.getComputedStyle(focused.querySelector('[data-slot="label"], .label') ?? focused);
    return {
      dark: popup.getAttribute("data-dark"),
      fontSize: text.fontSize, fontFamily: text.fontFamily, fontWeight: text.fontWeight,
      textTransform: text.textTransform, letterSpacing: text.letterSpacing, lineHeight: text.lineHeight, labelColor: text.color,
      popupBackground: surface.backgroundColor, popupColor: surface.color,
      popupBorderWidth: surface.borderTopWidth, popupBorderColor: surface.borderTopColor,
      popupRadius: surface.borderTopLeftRadius,
      heights: items.map(item => item.getBoundingClientRect().height),
      selectedBackground: selected.backgroundColor, selectedColor: selected.color,
      selectedLabelColor: selectedLabel.color, selectedBorderWidth: selected.borderLeftWidth,
      selectedOutline: selected.outlineStyle, selectedOutlineWidth: selected.outlineWidth, selectedOutlineColor: selected.outlineColor,
    };
  });
  assert.equal(appearance.dark, String(palette === "dark"));
  assert.equal(appearance.fontSize, "12px", `${palette} menu label typography: ${JSON.stringify(appearance)}`);
  assert.match(appearance.fontFamily, /^Tahoma(?:,|$)/u);
  assert.equal(appearance.fontWeight, "400");
  assert.equal(appearance.textTransform, "none");
  assert.ok(appearance.letterSpacing === "normal" || appearance.letterSpacing === "0px");
  assert.equal(appearance.lineHeight, "16.8px");
  assert.ok(appearance.heights.every(height => height >= 23 && height <= 30), `compact item heights: ${appearance.heights.join(", ")}`);
  assert.equal(appearance.popupBorderWidth, "1px");
  assert.ok(parseFloat(appearance.popupRadius) <= 2);
  assert.equal(appearance.popupBackground, palette === "light" ? "rgb(239, 239, 239)" : "rgb(37, 39, 43)");
  assert.equal(appearance.popupColor, palette === "light" ? "rgb(22, 22, 22)" : "rgb(232, 232, 232)");
  assert.equal(appearance.labelColor, appearance.popupColor);
  assert.equal(appearance.popupBorderColor, palette === "light" ? "rgb(162, 162, 162)" : "rgb(85, 85, 85)");
  assert.equal(appearance.selectedBackground, palette === "light" ? "rgb(216, 233, 250)" : "rgb(40, 69, 104)");
  assert.equal(appearance.selectedColor, palette === "light" ? "rgb(20, 46, 77)" : "rgb(255, 255, 255)");
  assert.equal(appearance.selectedLabelColor, appearance.selectedColor);
  assert.ok(parseFloat(appearance.selectedBorderWidth) <= 1);
  assert.equal(appearance.selectedOutline, "dotted");
  assert.equal(appearance.selectedOutlineWidth, "1px");
  assert.equal(appearance.selectedOutlineColor, palette === "light" ? "rgb(23, 61, 159)" : "rgb(154, 186, 255)");
}
