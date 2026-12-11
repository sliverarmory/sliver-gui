import assert from "node:assert/strict";
import type { Locator, Page } from "playwright-core";

export async function assertMonacoTheme(scope: Page | Locator, theme: "vs" | "vs-dark"): Promise<void> {
  const content = scope.locator(`.monaco-editor.${theme} .lines-content.monaco-editor-background`);
  await content.waitFor();
  const backgrounds = await content.evaluate((lines) => {
    const view = globalThis as unknown as {
      getComputedStyle(element: unknown): { backgroundColor: string };
    };
    return {
      editor: view.getComputedStyle(lines.closest(".monaco-editor")).backgroundColor,
      lines: view.getComputedStyle(lines).backgroundColor,
    };
  });
  const expected = theme === "vs-dark" ? "rgb(30, 30, 30)" : "rgb(255, 255, 254)";
  assert.deepEqual(backgrounds, { editor: expected, lines: expected }, `Rendered Monaco ${theme} backgrounds`);
}
