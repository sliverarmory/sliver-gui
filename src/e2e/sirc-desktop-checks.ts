import assert from "node:assert/strict";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright-core";
import { verifyWindowEdges } from "./sirc-edge-checks.js";
import { verifyWindowButtons, verifyWindowInteractions } from "./sirc-window-checks.js";
import { CHAT_GENERAL_ID, type ChatFixtureControl } from "./chat-fixture.js";

async function windowMenu(page: Page, name: string) {
  await page.getByRole("button", { name: "Window", exact: true }).click();
  const menu = page.getByRole("menu", { name: "Window", exact: true });
  await menu.getByRole("menuitem", { name, exact: true }).click();
  await menu.waitFor({ state: "hidden" });
}

async function verifySelection(page: Page) {
  // Drive Chromium's native selection. Replace only the write endpoint to preserve the user's clipboard.
  const text = page.getByText("Private hello from alice", { exact: true });
  await text.evaluate(element => {
    const clipboard = element.ownerDocument.defaultView!.navigator.clipboard;
    Object.defineProperty(clipboard, "writeText", { configurable: true, value: async (value: string) => {
      element.setAttribute("data-test-copy", value);
    } });
  });
  try {
    async function select() {
      const box = await text.boundingBox();
      assert.ok(box);
      await page.mouse.move(box.x + 1, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 8 });
      await page.mouse.up();
    }
    await select();
    assert.equal(await text.getAttribute("data-test-copy"), "Private hello from alice");
    await text.evaluate(element => element.removeAttribute("data-test-copy"));
    const options = page.getByRole("dialog", { name: "Options" });
    for (const enabled of [false, true]) {
      await page.keyboard.press("Alt+o");
      await options.getByRole("checkbox", { name: "Copy on selection" }).setChecked(enabled);
      await options.getByRole("button", { name: "Done" }).click();
      await options.waitFor({ state: "hidden" });
      if (!enabled) {
        await select();
        assert.equal(await text.getAttribute("data-test-copy"), null);
      }
    }
  } finally {
    await text.evaluate(element => {
      Reflect.deleteProperty(element.ownerDocument.defaultView!.navigator.clipboard, "writeText");
      element.ownerDocument.getSelection()?.removeAllRanges();
    });
  }
}

export async function verifyDesktopInteractions(
  page: Page, app: ElectronApplication, shell: string, artifacts: string,
) {
  const active = page.locator('.sirc-child-window[data-active="true"]');
  const general = page.locator(`[data-window-key="channel:${CHAT_GENERAL_ID}"]`);
  const alice = page.locator('[data-window-key="dm:alice"]');
  const desktop = page.locator(".sirc-desktop");
  const compose = active.getByRole("textbox", { name: "Message or command" });
  const tabs = page.getByRole("tablist", { name: "Open windows" });
  const generalTab = tabs.getByRole("tab", { name: /^#general/u });
  const aliceTab = tabs.getByRole("tab", { name: /^alice/u });
  const incoming = (body: string) => app.evaluate((_electron, message) => {
    (globalThis as unknown as { __SLIVER_GUI_CHAT_E2E_CONTROL__: ChatFixtureControl }).__SLIVER_GUI_CHAT_E2E_CONTROL__.incoming(message);
  }, body);
  await verifySelection(page);
  await verifyWindowInteractions(page);
  await page.keyboard.press("Alt+2");
  await general.getByRole("log").getByText("Latest channel message", { exact: true }).waitFor();
  await page.keyboard.press("Alt+j");
  const favorites = page.getByRole("dialog", { name: "Favorites" });
  await favorites.getByRole("button", { name: "Add current channel" }).click();
  await favorites.getByRole("button", { name: "#general" }).waitFor();
  await favorites.getByRole("button", { name: "Remove current channel" }).click();
  await favorites.getByRole("button", { name: "Done" }).click();
  await favorites.waitFor({ state: "hidden" });
  await page.keyboard.press("Alt+k");
  const colors = page.getByRole("dialog", { name: "Colors" });
  await colors.getByRole("combobox", { name: "Highlights" }).selectOption("purple");
  await colors.getByRole("button", { name: "Done" }).click();
  await colors.waitFor({ state: "hidden" });
  await page.keyboard.press("Alt+l");
  await page.locator(".sirc-directory").waitFor();
  await page.keyboard.press("Control+F4");
  await tabs.getByRole("tab", { name: "chat", selected: true }).waitFor();
  await page.keyboard.press("Control+Shift+Tab");
  await alice.getByRole("log").getByText("Private hello from alice").waitFor();

  await compose.fill("Draft in alice");
  await windowMenu(page, "Window settings");
  const options = page.getByRole("dialog", { name: "Window settings" });
  await options.getByRole("checkbox", { name: "Timestamps" }).check();
  await options.getByRole("slider", { name: "Font size" }).fill("18");
  await options.getByRole("slider", { name: "Line spacing" }).fill("3");
  await options.getByRole("combobox", { name: "Input height" }).selectOption("double");
  await options.getByRole("button", { name: "Done" }).click();
  await options.waitFor({ state: "hidden" });
  await windowMenu(page, "Tile vertically");
  await page.locator('.sirc-desktop[data-layout="vertical"]').waitFor();
  await general.getByText("Latest channel message", { exact: true }).waitFor();
  assert.equal(await desktop.locator(".sirc-child-window").count(), 3);
  await verifyWindowButtons(page, 3);
  const first = await general.boundingBox();
  const second = await alice.boundingBox();
  assert.ok(first && second && first.x + first.width <= second.x);
  assert.equal(await general.locator("time").count(), 0);
  assert.ok(await alice.locator("time").count() > 0);
  assert.equal(await alice.locator(".sirc-line").first().evaluate(node => node.ownerDocument.defaultView!.getComputedStyle(node).lineHeight), "21px");
  assert.ok(await compose.evaluate(input => input.clientHeight >= 44));

  await incoming("Unread in a tiled window");
  await general.getByText("Unread in a tiled window", { exact: true }).waitFor();
  await tabs.locator('[data-activity="message"]').filter({ hasText: "#general" }).waitFor();
  await incoming("chat-fixture, check the channel");
  await tabs.locator('[data-activity="mention"][data-color="purple"]').filter({ hasText: "#general" }).waitFor();
  const marker = general.getByRole("separator", { name: "Unread messages" });
  await marker.waitFor();
  await page.screenshot({ path: join(artifacts, shell + "-sirc-tiled.png"), animations: "disabled" });

  await general.locator("textarea").click();
  await general.locator("textarea:focus").waitFor();
  assert.equal(await generalTab.getAttribute("aria-selected"), "true");
  assert.equal(await compose.inputValue(), "");
  await compose.fill("Draft in general");
  assert.equal(await alice.locator("textarea").inputValue(), "Draft in alice");
  await general.getByText("Unread in a tiled window", { exact: true }).waitFor();
  await general.locator(".sirc-log").evaluate(log => { log.scrollTop = 0; });
  await general.getByRole("button", { name: "Jump to latest" }).waitFor();
  await page.keyboard.press("Control+l");
  await marker.waitFor();
  assert.ok(await marker.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const log = node.closest('[role="log"]')!.getBoundingClientRect();
    return rect.top >= log.top && rect.bottom <= log.bottom;
  }));
  await compose.clear();
  await app.evaluate(() => {
    const fixture = (globalThis as unknown as { __SLIVER_GUI_CHAT_E2E_CONTROL__: ChatFixtureControl }).__SLIVER_GUI_CHAT_E2E_CONTROL__;
    fixture.incomingHistory({ operatorName: "alice" }, 55);
  });
  await alice.getByText("Missed message 55", { exact: true }).waitFor();
  await aliceTab.click();
  await alice.getByRole("button", { name: "Load older messages" }).waitFor();
  assert.equal(await alice.getByText("Missed message 1", { exact: true }).count(), 0);
  await page.keyboard.press("Control+l");
  await alice.getByText("Missed message 1", { exact: true }).waitFor();
  const firstUnread = alice.getByRole("separator", { name: "Unread messages" });
  assert.match(await firstUnread.evaluate(line => line.nextElementSibling?.textContent ?? ""), /Missed message 1$/u);
  await generalTab.click();
  await windowMenu(page, "Tile horizontally");
  const upper = await general.boundingBox();
  const lower = await alice.boundingBox();
  assert.ok(upper && lower && upper.y + upper.height <= lower.y);
  await windowMenu(page, "Cascade");
  const start = await general.boundingBox();
  const heading = await general.locator("header").boundingBox();
  assert.ok(start && heading);
  await page.mouse.move(heading.x + heading.width - 84, heading.y + 9);
  await page.mouse.down();
  await page.mouse.move(heading.x + heading.width - 54, heading.y + 29, { steps: 5 });
  await page.mouse.up();
  const moved = await general.boundingBox();
  assert.ok(moved && moved.x > start.x && moved.y > start.y, JSON.stringify({ start, moved }));
  await general.locator(".sirc-window-grip").press("ArrowLeft");
  assert.equal((await general.boundingBox())!.width, moved.width - 12);
  await verifyWindowEdges(page, general);
  await verifyWindowButtons(page, 3);
  await page.screenshot({ path: join(artifacts, shell + "-sirc-cascade.png"), animations: "disabled" });
  await general.getByRole("button", { name: "Minimize", exact: true }).click();
  await general.waitFor({ state: "hidden" });
  assert.equal(await generalTab.getAttribute("data-minimized"), "true");
  await generalTab.click();
  await general.getByRole("button", { name: "Maximize", exact: true }).click();
  assert.equal(await desktop.locator(".sirc-child-window").count(), 1);
  await verifyWindowButtons(page, 1);
  await page.locator(".sirc-menubar").getByRole("button", { name: "Restore", exact: true }).click();
  await alice.waitFor();
  await windowMenu(page, "Minimize all");
  assert.equal(await desktop.locator(".sirc-child-window").count(), 0);
  await windowMenu(page, "Tile vertically");
  await aliceTab.click();
  await alice.getByRole("button", { name: "Maximize", exact: true }).click();
  assert.equal(await compose.inputValue(), "Draft in alice");
  await compose.clear();
  await windowMenu(page, "Window settings");
  await options.getByRole("button", { name: "Use global settings" }).click();
  await options.getByRole("button", { name: "Done" }).click();
  await options.waitFor({ state: "hidden" });
  assert.equal(await alice.locator("time").count(), 0);
}
