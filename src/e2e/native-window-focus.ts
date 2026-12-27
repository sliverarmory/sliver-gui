import { setTimeout as delay } from "node:timers/promises";
import type { ElectronApplication } from "playwright-core";

export async function focusOwnedWindow(
  application: ElectronApplication,
  windowId: number,
  timeoutMs = 5_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    const state = await application.evaluate(({ app, BrowserWindow }, input) => {
      const window = BrowserWindow.fromId(input.windowId);
      if (!window || window.isDestroyed() || window.webContents.isDestroyed()) {
        throw new Error(`Owned native window ${input.windowId} is unavailable`);
      }
      const focusable = process.platform === "darwin" || process.platform === "win32"
        ? window.isFocusable() : null;
      if (focusable === false) throw new Error(`Owned native window ${input.windowId} is not focusable`);
      const state = {
        active: process.platform === "darwin" ? app.isActive() : null,
        hidden: process.platform === "darwin" ? app.isHidden() : null,
        dockVisible: process.platform === "darwin" ? app.dock?.isVisible() ?? false : null,
        focusedWindowId: BrowserWindow.getFocusedWindow()?.id ?? null,
        visible: window.isVisible(),
        focusable,
        minimized: window.isMinimized(),
        windowFocused: window.isFocused(),
        contentsFocused: window.webContents.isFocused(),
      };
      const ready = state.active !== false && state.focusedWindowId === input.windowId &&
        state.visible && !state.minimized && state.windowFocused && state.contentsFocused;
      if (!ready && input.requestFocus) {
        if (state.minimized) window.restore();
        window.show();
        window.moveTop();
        if (process.platform === "darwin" && state.hidden) app.show();
        app.focus({ steal: true });
      }
      return state;
    }, { windowId, requestFocus: Date.now() < deadline });
    if (state.active !== false && state.focusedWindowId === windowId &&
        state.visible && !state.minimized && state.windowFocused && state.contentsFocused) return;
    if (Date.now() >= deadline) {
      throw new Error(`Owned native window ${windowId} did not receive focus: ${JSON.stringify(state)}`);
    }
    // Native app activation settles on the main run loop before key-window focus.
    await delay(Math.min(25, Math.max(0, deadline - Date.now())));
    await application.evaluate(({ BrowserWindow }, id) => {
      const window = BrowserWindow.fromId(id);
      if (!window || window.isDestroyed() || window.webContents.isDestroyed()) {
        throw new Error(`Owned native window ${id} is unavailable`);
      }
      if ((process.platform === "darwin" || process.platform === "win32") && !window.isFocusable()) {
        throw new Error(`Owned native window ${id} is not focusable`);
      }
      window.focus();
      window.webContents.focus();
    }, windowId);
  }
}
