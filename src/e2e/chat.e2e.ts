import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { _electron as electron, type ElectronApplication, type Page } from "playwright-core";
import type { SliverDesktopAPI } from "../shared/contracts.js";
import type { ChatFixtureControl } from "./chat-fixture.js";
import { CHAT_GENERAL_ID } from "./chat-fixture.js";
import { cleanupOwnedApplication } from "./packaged-application-update-support.js";

const repositoryRoot = resolve(import.meta.dirname, "../../..");

for (const style of ["classic", "eva"] as const) {
  test(`${style} chat uses the application bridge for history, live messages and conversations`, { timeout: 90_000 }, async context => {
    const root = await mkdtemp(join(tmpdir(), "sliver-gui-chat-"));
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
      const page = await application.firstWindow();
      const nativeWindow = await application.browserWindow(page);
      await nativeWindow.evaluate(window => window.setSize(1400, 960));
      page.setDefaultTimeout(10_000);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", message => {
        if (/Content Security Policy/iu.test(message.text())) errors.push(message.text());
      });
      await page.getByRole("dialog", { name: "Saved configurations" }).getByRole("button", { name: "Connect", exact: true }).click();
      await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
      await page.getByRole("row", { name: "Chat", exact: true }).click();
      await page.getByRole("heading", { name: "Chat", exact: true }).waitFor();
      const connectedToast = page.getByRole("alertdialog", { name: "Connected", exact: true });
      if (await connectedToast.count()) await connectedToast.getByRole("button", { name: "Close", exact: true }).press("Enter");
      await page.locator(style === "eva" ? 'html[data-interface-style="eva"]' : "html:not([data-interface-style])").waitFor({ state: "attached" });
      assert.equal(await page.getByRole("button", { name: "Back to conversations", exact: true }).isVisible(), false);
      const log = page.getByRole("log", { name: / messages$/u });
      const composer = page.getByRole("textbox", { name: "Message", exact: true });
      const send = page.getByRole("button", { name: "Send message", exact: true });
      await log.getByText("Latest channel message", { exact: true }).waitFor();
      assert.equal(await log.getByText("Earlier channel message", { exact: true }).count(), 0);
      await page.getByRole("button", { name: "Load older messages", exact: true }).click();
      await log.getByText("Earlier channel message", { exact: true }).waitFor();
      await composer.fill("   ");
      assert.equal(await send.isDisabled(), true);
      await composer.fill("Message from " + style);
      await composer.press("Shift+Enter");
      await composer.pressSequentially("with a second line");
      await send.click();
      await log.getByText("Message from " + style + " with a second line", { exact: true }).waitFor();
      assert.equal(await log.getByText("Message from " + style + " with a second line", { exact: true }).count(), 1);
      const outgoingContrast = await page.locator(".chat-outgoing .chat-message__bubble").last().evaluate(element => {
        const style = element.ownerDocument.defaultView!.getComputedStyle(element);
        const canvas = element.ownerDocument.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d")!;
        const luminance = (color: string) => {
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
          const channels = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map(value => {
            const srgb = value / 255;
            return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
          });
          return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
        };
        const ink = luminance(style.color);
        const surface = luminance(style.backgroundColor);
        return (Math.max(ink, surface) + 0.05) / (Math.min(ink, surface) + 0.05);
      });
      assert.ok(outgoingContrast >= 4.5, `${style} outgoing text contrast must be at least 4.5, got ${outgoingContrast}`);
      assert.equal(await composer.inputValue(), "");
      await application.evaluate(() => {
        const control = (globalThis as unknown as { __SLIVER_GUI_CHAT_E2E_CONTROL__: ChatFixtureControl }).__SLIVER_GUI_CHAT_E2E_CONTROL__;
        control.incoming("Incoming channel update", undefined, true);
      });
      await log.getByText("Incoming channel update", { exact: true }).waitFor();
      assert.equal(await log.getByText("Incoming channel update", { exact: true }).count(), 1);
      await page.getByRole("button", { name: /^Members \(/u }).click();
      await page.getByRole("dialog", { name: "Members" }).getByRole("listitem").filter({ hasText: "alice" }).waitFor();
      await page.keyboard.press("Escape");
      await page.screenshot({ path: join(artifacts, style + ".png"), animations: "disabled" });

      await application.evaluate(() => (globalThis as unknown as { __SLIVER_GUI_CHAT_E2E_CONTROL__: ChatFixtureControl }).__SLIVER_GUI_CHAT_E2E_CONTROL__.failNextSend());
      await composer.fill("Keep this draft");
      await send.click();
      await page.getByText(/Fixture send failed/u).waitFor();
      assert.equal(await composer.inputValue(), "Keep this draft");
      await send.click();
      await log.getByText("Keep this draft", { exact: true }).waitFor();

      await chooseConversation(page, "alice");
      await log.getByText("Private hello from alice", { exact: true }).waitFor();
      assert.equal(await log.getByText("Incoming channel update").count(), 0);
      await composer.fill("Private reply");
      await composer.press("Enter");
      await log.getByText("Private reply", { exact: true }).waitFor();
      await chooseConversation(page, "#general");
      await log.getByText("Latest channel message", { exact: true }).waitFor();
      assert.equal(await log.getByText("Private reply").count(), 0);
      await chooseConversation(page, "#lounge");
      await page.getByRole("button", { name: "Join channel", exact: true }).click();
      await composer.fill("Joined lounge");
      await send.click();
      await log.getByText("Joined lounge", { exact: true }).waitFor();

      await page.getByRole("button", { name: "New channel", exact: true }).click();
      const create = page.getByRole("dialog", { name: "New channel", exact: true });
      await create.getByRole("textbox", { name: "Channel name", exact: true }).fill("#new-room");
      await create.getByRole("textbox", { name: "Topic", exact: true }).fill("Created from the GUI");
      await create.getByRole("button", { name: "Create channel", exact: true }).click();
      await create.waitFor({ state: "hidden" });
      await composer.fill("New room message");
      await send.click();
      await log.getByText("New room message", { exact: true }).waitFor();
      await page.getByRole("button", { name: "New message", exact: true }).click();
      const direct = page.getByRole("dialog", { name: "New message", exact: true });
      await direct.getByRole("textbox", { name: "Operator name", exact: true }).fill("bob");
      await direct.getByRole("button", { name: "Open conversation", exact: true }).click();
      await composer.fill("Hello bob");
      await send.click();
      await log.getByText("Hello bob", { exact: true }).waitFor();
      await chooseConversation(page, "#general");
      await composer.fill("Compact draft");
      await nativeWindow.evaluate(window => window.setSize(900, 800));
      await page.getByRole("button", { name: "Back to conversations", exact: true }).click();
      await chooseConversation(page, "alice");
      await log.getByText("Private reply", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Back to conversations", exact: true }).click();
      await chooseConversation(page, "#general");
      assert.equal(await composer.inputValue(), "Compact draft");
      assert.ok(await page.locator(".chat-page").evaluate(element => element.scrollWidth <= element.clientWidth));
      await log.getByText("Keep this draft", { exact: true }).waitFor();
      await page.screenshot({ path: join(artifacts, style + "-compact.png"), animations: "disabled" });
      await nativeWindow.evaluate(window => window.setSize(1400, 960));
      const calls = await application.evaluate(() => (globalThis as unknown as { __SLIVER_GUI_E2E_STATE__: { methods: string[] } }).__SLIVER_GUI_E2E_STATE__.methods);
      for (const method of ["chatOpen", "chatListChannels", "chatGetChannel", "chatListDMs", "chatGetHistory", "chatSendMessage", "chatMarkRead", "chatJoinChannel", "chatCreateChannel"]) assert.ok(calls.includes(method), method + " must cross the main/client boundary");

      const staleInput = await page.evaluate(async channelId => {
        const api = (globalThis as unknown as { sliver: SliverDesktopAPI }).sliver;
        const snapshot = await api.getSnapshot();
        if (!snapshot.connection.epoch || !snapshot.connection.incarnation) throw new Error("Expected a connected chat workspace");
        return { connectionEpoch: snapshot.connection.epoch, connectionIncarnation: snapshot.connection.incarnation, target: { channelId }, body: "Stale request" };
      }, CHAT_GENERAL_ID);
      await page.evaluate(async () => (globalThis as unknown as { sliver: SliverDesktopAPI }).sliver.disconnect());
      await log.waitFor({ state: "hidden" });
      const staleResult = await page.evaluate(async input => (globalThis as unknown as { sliver: SliverDesktopAPI }).sliver.chatSend(input), staleInput);
      assert.equal(staleResult.ok, false);
      assert.equal(await page.getByText("Hello bob", { exact: true }).count(), 0);
      assert.deepEqual(errors, []);
    } catch (error) {
      const page = application?.windows()[0];
      if (page) {
        await page.screenshot({ path: join(artifacts, style + "-failure.png"), animations: "disabled" });
        await writeFile(join(artifacts, style + "-failure.txt"), await page.locator("body").ariaSnapshot());
      }
      throw error;
    } finally {
      if (application) await cleanupOwnedApplication(application, "chat E2E", 5000);
      await rm(root, { recursive: true, force: true });
    }
  });
}

async function chooseConversation(page: Page, name: string): Promise<void> {
  await page.getByRole("row", { name, exact: true }).click();
}
