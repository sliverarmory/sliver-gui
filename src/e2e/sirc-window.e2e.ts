import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { _electron as electron, type ElectronApplication, type Page } from "playwright-core";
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
      await transcript.getByText("Latest channel message", { exact: true }).waitFor();
      await verifyToolsMenu(chat, style, "light", artifacts);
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
      const composer = chat.getByRole("textbox", { name: "Message or command", exact: true });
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
      const nicklist = chat.getByRole("complementary", { name: "Nickname list", exact: true });
      await nicklist.getByRole("button", { name: "~chat-fixture", exact: true }).click();
      await nicklist.getByRole("button", { name: "alice", exact: true }).click({ button: "right" });
      const contextMenu = chat.getByRole("menu", { name: "Application context menu", exact: true });
      await contextMenu.getByRole("menuitem", { name: "Whois", exact: true }).click();
      await transcript.getByText(/\* alice is online/u).waitFor();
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
      await chat.locator(".sirc-search-results").getByText("Window message from " + style, { exact: true }).waitFor();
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
      await chat.screenshot({ path: join(artifacts, style + "-sirc.png"), animations: "disabled" });
      await native.evaluate(window => window.setSize(960, 700));
      assert.ok(await chat.locator(".sirc-client").evaluate(element => element.scrollWidth <= element.clientWidth));
      await chat.screenshot({ path: join(artifacts, style + "-sirc-compact.png"), animations: "disabled" });
      await native.evaluate(window => window.setSize(1280, 900));
      await chat.getByRole("button", { name: "Options", exact: true }).click();
      await options.getByRole("checkbox", { name: "Dark background", exact: true }).check();
      await options.getByRole("button", { name: "Done", exact: true }).click();
      assert.equal(await chat.locator(".sirc-client").getAttribute("data-dark"), "true");
      await verifyToolsMenu(chat, style, "dark", artifacts);
      await chat.screenshot({ path: join(artifacts, style + "-sirc-dark.png"), animations: "disabled" });

      const closed = chat.waitForEvent("close");
      await chat.getByRole("textbox", { name: "Message or command", exact: true }).fill("/quit");
      await Promise.all([closed, chat.getByRole("textbox", { name: "Message or command", exact: true }).press("Enter").catch(error => {
        if (!chat.isClosed()) throw error;
      })]);
      await workspace.getByRole("button", { name: "sIRC", exact: true }).click();
      chat = await chatPage(application);
      await chat.getByRole("log", { name: "Chat transcript", exact: true }).getByText("Window message from " + style, { exact: true }).waitFor();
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
  await menu.evaluate(async menu => {
    const popup = menu.closest(".sirc-popup") ?? menu;
    await Promise.all(popup.getAnimations({ subtree: true }).map((animation: { finished: Promise<unknown> }) => animation.finished.catch(() => undefined)));
  });
  const appearance = await menu.evaluate(menu => {
    const view = menu.ownerDocument.defaultView!;
    const popup = menu.closest(".sirc-popup")!;
    const items = [...menu.querySelectorAll('[role="menuitem"]')];
    const label = items[0]!.querySelector('[data-slot="label"], .label') ?? items[0]!;
    const focused = items.find(item => item === menu.ownerDocument.activeElement)!;
    const surface = view.getComputedStyle(popup);
    const text = view.getComputedStyle(label);
    const selected = view.getComputedStyle(focused);
    const selectedLabel = view.getComputedStyle(focused.querySelector('[data-slot="label"], .label') ?? focused);
    return {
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
  await page.screenshot({ path: join(artifacts, `${shell}-sirc-tools-${palette}.png`), animations: "disabled" });
  assert.equal(appearance.fontSize, "12px", `${shell}/${palette} dropdown label typography: ${JSON.stringify(appearance)}`);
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
