import type { Page } from "playwright-core";

/** Exercise renderer Copy actions without reading or changing the host clipboard. */
export async function withIsolatedClipboard<T>(
  page: Pick<Page, "evaluateHandle">,
  action: (readText: () => Promise<string>) => Promise<T>,
): Promise<T> {
  const capture = await page.evaluateHandle(() => {
    const clipboard = (navigator as unknown as { clipboard: { writeText: (value: string) => Promise<void> } }).clipboard;
    const original = Object.getOwnPropertyDescriptor(clipboard, "writeText");
    let text = "";
    Object.defineProperty(clipboard, "writeText", {
      configurable: true,
      value: async (value: string) => { text = value; },
    });
    return {
      readText: () => text,
      restore: () => {
        if (original) Object.defineProperty(clipboard, "writeText", original);
        else Reflect.deleteProperty(clipboard, "writeText");
      },
    };
  });
  try {
    return await action(() => capture.evaluate((state) => state.readText()));
  } finally {
    try { await capture.evaluate((state) => state.restore()); }
    finally { await capture.dispose(); }
  }
}
