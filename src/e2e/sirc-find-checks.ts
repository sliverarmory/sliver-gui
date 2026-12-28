import assert from "node:assert/strict";
import type { Locator, Page } from "playwright-core";

async function verifyWrappedCopy(log: Locator) {
  // Exercise Chromium's text layout and selection without altering any message or the OS clipboard.
  const result = await log.evaluate(element => {
    const document = element.ownerDocument;
    const view = document.defaultView!;
    const clipboard = view.navigator.clipboard;
    const write = Object.getOwnPropertyDescriptor(clipboard, "writeText");
    const copies: string[] = [];
    const fixture = document.createElement("div");
    fixture.textContent = "ABCDEF123456";
    Object.assign(fixture.style, { position: "absolute", left: "0", top: "0", width: "6ch", wordBreak: "break-all" });
    const selection = document.getSelection()!;
    Object.defineProperty(clipboard, "writeText", { configurable: true, value: async (text: string) => { copies.push(text); } });
    try {
      element.append(fixture);
      const text = fixture.firstChild!;
      for (const shiftKey of [false, true]) {
        fixture.dispatchEvent(new view.MouseEvent("mousedown", { bubbles: true, button: 0 }));
        selection.setBaseAndExtent(text, 0, text, 12);
        fixture.dispatchEvent(new view.MouseEvent("mouseup", { bubbles: true, button: 0, shiftKey }));
      }
      return copies;
    } finally {
      selection.removeAllRanges();
      fixture.remove();
      if (write) Object.defineProperty(clipboard, "writeText", write);
      else Reflect.deleteProperty(clipboard, "writeText");
    }
  });
  assert.deepEqual(result, ["ABCDEF123456", "ABCDEF\n123456"]);
}

export async function verifyLocalFind(page: Page) {
  const active = page.locator('.sirc-child-window[data-active="true"]');
  const log = active.getByRole("log");
  const input = active.getByRole("textbox", { name: "Message or command", exact: true });
  const original = await input.inputValue();
  const draft = "Keep this draft";
  await input.fill(draft);
  const { bottom, line, height } = await log.evaluate(element => {
    element.scrollTop = element.scrollHeight;
    const line = parseFloat(element.ownerDocument.defaultView!.getComputedStyle(element).lineHeight);
    return { bottom: element.scrollTop, line, height: element.clientHeight };
  });
  const top = () => log.evaluate(element => element.scrollTop);
  assert.ok(bottom > line, "fixture must overflow by more than one line");
  await input.press("Control+PageUp");
  assert.equal(await top(), bottom - line);
  await input.press("Control+PageDown");
  assert.equal(await top(), bottom);
  await input.press("PageUp");
  assert.equal(await top(), Math.max(0, bottom - height + line));
  await input.press("PageDown");
  assert.equal(await top(), bottom);

  const rows = await log.locator(".sirc-line").filter({ hasText: "Channel history " }).allInnerTexts();
  assert.ok(rows.length > 1);
  const find = active.getByRole("textbox", { name: "Find in window", exact: true });
  const highlight = () => log.evaluate(element => {
    const view = element.ownerDocument.defaultView!;
    const range = view.CSS.highlights.get("sirc-find-current")?.values().next().value;
    if (!(range instanceof view.Range)) return null;
    const row = range.startContainer.parentElement!.closest(".sirc-line")!;
    const rect = range.getBoundingClientRect();
    const viewport = element.getBoundingClientRect();
    return { row: row.textContent, match: range.toString(), visible: rect.top >= viewport.top && rect.bottom <= viewport.bottom };
  });
  await input.press("Control+f");
  await find.waitFor();
  assert.ok(await find.evaluate(field => field === field.ownerDocument.activeElement));
  await find.fill("channel history ");
  const offsets = await active.locator(".sirc-find button").evaluateAll(buttons => buttons.map(button => {
    const box = button.getBoundingClientRect();
    const glyph = button.querySelector("svg")!.getBoundingClientRect();
    const field = button.parentElement!.querySelector("input")!.getBoundingClientRect();
    return [(box.left + box.right - glyph.left - glyph.right) / 2, (box.top + box.bottom - glyph.top - glyph.bottom) / 2,
      (box.top + box.bottom - field.top - field.bottom) / 2];
  }));
  assert.equal(offsets.length, 3);
  assert.ok(offsets.flat().every(offset => Math.abs(offset) <= 0.5), JSON.stringify(offsets));
  const at = async (index: number) => {
    assert.equal(await active.locator(".sirc-find output").innerText(), `${index + 1} / ${rows.length}`);
    assert.deepEqual(await highlight(), { row: rows[index], match: "Channel history ", visible: true });
  };
  await at(0);
  await find.press("Shift+Enter");
  await at(rows.length - 1);
  await find.press("Enter");
  await at(0);
  await find.fill("Earlier channel message");
  assert.equal(await highlight(), null);
  assert.equal(await active.locator(".sirc-find output").innerText(), "0 / 0");
  await find.fill("Latest channel message");
  assert.equal((await highlight())?.visible, true);
  await find.press("Escape");
  await find.waitFor({ state: "hidden" });
  assert.equal(await highlight(), null);
  assert.ok(await input.evaluate(field => field === field.ownerDocument.activeElement));
  assert.equal(await input.inputValue(), draft);
  await verifyWrappedCopy(log);
  await input.fill(original);
  await log.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await active.getByRole("button", { name: "Jump to latest" }).waitFor({ state: "hidden" });
  assert.equal(await log.getByText("Earlier channel message", { exact: true }).count(), 0);
}
