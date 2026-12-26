import assert from "node:assert/strict";
import type { Locator, Page } from "playwright-core";

import type { SliverDesktopAPI } from "../shared/contracts.js";

export function nodeByLabel(page: Page, label: string): Locator {
  return page.getByTestId("topology-node").filter({ has: page.locator("strong").filter({ hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}$`, "u") }) });
}

export async function inspectorProperty(page: Page, label: string): Promise<string> {
  return page.getByRole("complementary", { name: "Infrastructure details", exact: true })
    .locator("dl > div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd").innerText();
}

export async function fitGraph(page: Page): Promise<void> {
  await page.getByRole("status").filter({ hasText: "Arranging infrastructure" }).waitFor({ state: "hidden" });
  assert.equal(await page.locator('.topology-graph__message[role="alert"]').count(), 0);
  await page.getByRole("button", { name: "Fit view", exact: true }).click();
  await page.evaluate(async () => {
    const browser = globalThis as unknown as { requestAnimationFrame: (callback: () => void) => number };
    await new Promise<void>((resolve) => browser.requestAnimationFrame(() => browser.requestAnimationFrame(resolve)));
  });
}

export async function useDarkTheme(page: Page): Promise<void> {
  const updated = await page.evaluate(async () => {
    const api = (globalThis as unknown as { sliver: SliverDesktopAPI }).sliver;
    const settings = await api.getApplicationSettings();
    return api.updateApplicationSettings({
      expectedRevision: settings.revision,
      settings: {
        theme: "dark", appIcon: settings.appIcon, reduceMotion: settings.reduceMotion,
        language: settings.language,
        interfaceStyle: settings.interfaceStyle,
        disableWindowTransparency: settings.disableWindowTransparency,
        reportScreenshotDirectory: settings.reportScreenshotDirectory,
        commandPaletteShortcut: settings.commandPaletteShortcut, keyboardShortcuts: settings.keyboardShortcuts,
        terminal: settings.terminal,
        overview: settings.overview,
        rdp: settings.rdp,
      },
    });
  });
  assert.ok(updated.ok);
  await page.locator("html.dark").waitFor();
}
