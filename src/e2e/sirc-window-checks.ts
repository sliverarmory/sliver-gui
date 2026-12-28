import assert from "node:assert/strict";
import type { Page } from "playwright-core";

/** Compare rendered glyphs and actual hit targets, independently of OS pixel density. */
export async function verifyWindowButtons(page: Page, expected: number) {
  const groups = await page.locator(".sirc-window-controls").evaluateAll(rows => rows.map(row => {
    const rect = row.parentElement!.getBoundingClientRect();
    const center = (box: { top: number; height: number }) => box.top + box.height / 2;
    const active = !row.closest('[data-active="false"]');
    return Array.from(row.querySelectorAll("button") as (typeof row)[], button => {
      const box = button.getBoundingClientRect();
      const icon = button.querySelector("svg")!.getBoundingClientRect();
      return {
        name: button.getAttribute("aria-label"), left: box.left, right: box.right,
        width: box.width, height: box.height, dy: center(box) - center(rect),
        glyphX: icon.left + icon.width / 2 - (box.left + box.width / 2), glyphY: center(icon) - center(box),
        hit: !active || button.contains(row.ownerDocument.elementFromPoint(box.left + box.width / 2, center(box))),
      };
    });
  }));
  assert.equal(groups.length, expected);
  for (const group of groups) {
    assert.ok(group.length === 2 || group.length === 3);
    for (const [index, button] of group.entries()) {
      const details = JSON.stringify(button);
      assert.equal(button.width, 18, details);
      assert.equal(button.height, 18, details);
      assert.equal(button.dy, 0, details);
      assert.equal(button.glyphX, 0, details);
      assert.equal(button.glyphY, 0, details);
      assert.ok(button.hit, details);
      if (index > 0) assert.equal(button.left - group[index - 1]!.right, 1, details);
    }
  }
  const tools = await page.locator(".sirc-toolbar .sirc-tool, .sirc-system-menu").evaluateAll(buttons => buttons.map(button => {
    const rect = button.getBoundingClientRect();
    const icon = button.querySelector("svg")!.getBoundingClientRect();
    return [icon.left + icon.width / 2 - (rect.left + rect.width / 2), icon.top + icon.height / 2 - (rect.top + rect.height / 2)];
  }));
  assert.ok(tools.length && tools.every(offsets => offsets.every(value => Math.abs(value) <= 0.5)), JSON.stringify(tools));
}

async function verifyNoChannel(page: Page) {
  for (const [name, items] of [["Commands", ["Channel properties", "Leave channel"]], ["Favorites", ["Add current channel"]]] as const) {
    await page.getByRole("button", { name, exact: true }).click();
    const menu = page.getByRole("menu", { name, exact: true });
    for (const label of items) assert.ok(await menu.getByRole("menuitem", { name: label, exact: true }).isDisabled(), label);
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
  }
}

export async function verifyWindowInteractions(page: Page) {
  const tabs = page.locator(".sirc-switchbar");
  const channel = tabs.getByRole("tab", { name: /^#general/u });
  const alice = tabs.getByRole("tab", { name: /^alice/u });
  const compose = page.getByRole("textbox", { name: "Message or command" });
  const log = page.getByRole("log");
  const tree = page.locator(".sirc-tree");
  const popup = page.getByRole("menu", { name: "Application context menu" });

  // The only send in this check goes to the fixture's private conversation.
  await compose.fill("/literal example");
  await compose.press("Control+Enter");
  await log.getByText("/literal example", { exact: true }).waitFor();
  await compose.press("ArrowUp");
  assert.equal(await compose.inputValue(), "//literal example");
  await compose.press("ArrowDown");
  await compose.press("Control+n");
  await tabs.getByRole("tab", { name: /^#general/u, selected: true }).waitFor();
  await compose.press("ArrowUp");
  assert.equal(await compose.inputValue(), "/query alice");
  await compose.press("ArrowDown");
  assert.equal(await compose.inputValue(), "");
  await compose.fill("draft\nline two");
  await compose.press("Control+ArrowUp");
  assert.equal(await compose.inputValue(), "/query alice");
  await compose.press("Control+ArrowDown");
  assert.equal(await compose.inputValue(), "draft\nline two");
  await compose.fill("#gen");
  await compose.press("Tab");
  assert.equal(await compose.inputValue(), "#general ");
  await compose.clear();
  await compose.press("Tab");
  assert.equal(await compose.inputValue(), "/msg alice ");
  await compose.clear();
  await compose.press("Control+t");
  await tree.locator('button[aria-current="true"]:focus').waitFor();
  await page.keyboard.press("Control+t");
  await page.locator(".sirc-inputbar textarea:focus").waitFor();

  await page.keyboard.press("Alt+1");
  await verifyNoChannel(page);
  await page.keyboard.press("Control+f");
  const find = page.getByRole("textbox", { name: "Find in window" });
  await find.fill("sIRC · Sliver Chat");
  assert.equal(await page.locator(".sirc-find output").innerText(), "1 / 1");
  await find.press("Escape");
  await page.keyboard.press("Control+Shift+f");
  const search = page.getByRole("dialog", { name: "Search messages" });
  const all = search.getByRole("checkbox", { name: "Search all accessible conversations" });
  assert.ok(await all.isChecked() && await all.isDisabled());
  await search.getByRole("button", { name: "Cancel" }).click();
  await search.waitFor({ state: "hidden" });

  await channel.click();
  await page.keyboard.press("Alt+l");
  await page.locator(".sirc-directory").waitFor();
  await verifyNoChannel(page);
  await compose.fill("/part");
  await compose.press("Enter");
  await page.getByRole("alert").filter({ hasText: "Select a channel first" }).waitFor();
  assert.equal(await compose.inputValue(), "/part");
  await compose.clear();
  await channel.click();
  await tabs.getByRole("tab", { name: "Channels list" }).click({ modifiers: ["Shift"] });
  assert.equal(await channel.getAttribute("aria-selected"), "true");
  assert.equal(await tabs.getByRole("tab", { name: "Channels list" }).count(), 0);
  await alice.click({ modifiers: ["Control"] });
  assert.equal(await alice.getAttribute("data-minimized"), "true");
  assert.equal(await channel.getAttribute("aria-selected"), "true");
  await tree.getByRole("button", { name: "alice", exact: true }).click({ button: "right" });
  await popup.getByRole("menuitem", { name: "Restore", exact: true }).click();
  await popup.waitFor({ state: "hidden" });
  await log.getByText("Private hello from alice", { exact: true }).waitFor();
  assert.equal(await alice.getAttribute("aria-selected"), "true");
  await channel.click({ button: "right" });
  await popup.getByRole("menuitem", { name: "Minimize", exact: true }).click();
  await popup.waitFor({ state: "hidden" });
  // Application menu actions run after the popover unmounts.
  await tabs.locator('button[data-minimized="true"]').filter({ hasText: "#general" }).waitFor();
  assert.equal(await alice.getAttribute("aria-selected"), "true");
  await channel.click();
  await page.keyboard.press("Control+q");
  await log.getByText("Private hello from alice", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Window menu · alice" }).click();
  await page.getByRole("menu", { name: "Window menu · alice" }).getByRole("menuitem", { name: "Restore", exact: true }).click();
  await page.locator('.sirc-desktop[data-layout="cascade"]').waitFor();
  await page.keyboard.press("Alt+x");
  await page.locator('.sirc-desktop[data-layout="maximized"]').waitFor();
  assert.equal(await page.locator(".sirc-window-edge").count(), 0);
  assert.match(await page.title(), /\[alice\]/u);
}
