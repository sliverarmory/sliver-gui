import assert from "node:assert/strict";
import type { ElectronApplication, Page } from "playwright-core";

export async function surfacePage(application: ElectronApplication, surface: string): Promise<Page> {
  let page: Page | undefined;
  await waitFor(async () => {
    page = application.windows().find((candidate) => !candidate.isClosed() &&
      candidate.url() === `sliver://app/index.html?surface=${surface}`);
    return Boolean(page);
  }, `${surface} window opens`);
  return page!;
}

export async function invokeMenu(application: ElectronApplication, page: Page, itemId: string): Promise<void> {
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

export async function waitFor(predicate: () => Promise<boolean>, description: string): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`Timed out: ${description}`);
}

export async function sendNativeContextMenu(
  application: ElectronApplication,
  page: Page,
  point: { readonly x: number; readonly y: number },
): Promise<void> {
  const sent = await application.evaluate(({ app, BrowserWindow }, input) => {
    const window = BrowserWindow.getAllWindows().find((candidate) => candidate.webContents.getURL() === input.url);
    if (!window) return false;
    app.focus({ steal: true });
    window.show();
    window.focus();
    window.webContents.focus();
    const event = {
      x: Math.max(0, Math.round(input.x)),
      y: Math.max(0, Math.round(input.y)),
      button: "right" as const,
      clickCount: 1,
    };
    window.webContents.sendInputEvent({ type: "mouseDown", ...event });
    window.webContents.sendInputEvent({ type: "mouseUp", ...event });
    return true;
  }, { ...point, url: page.url() });
  assert.equal(sent, true, `expected a native Electron window for ${page.url()}`);
}
