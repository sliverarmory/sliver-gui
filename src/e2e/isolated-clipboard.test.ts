// @vitest-environment node
import type { Page } from "playwright-core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { withIsolatedClipboard } from "./isolated-clipboard.js";

afterEach(() => vi.unstubAllGlobals());

function fakePage() {
  const dispose = vi.fn(async () => undefined);
  const page = {
    evaluateHandle: async (install: () => unknown) => {
      const state = install();
      return { evaluate: async (read: (value: unknown) => unknown) => read(state), dispose };
    },
  } as unknown as Pick<Page, "evaluateHandle">;
  return { page, dispose };
}

describe("isolated E2E clipboard", () => {
  it.each([false, true])("restores an own writeText descriptor after an assertion failure: %s", async (fail) => {
    const hostFormats = { text: "user text", html: "<b>user text</b>", image: new Uint8Array([1, 2, 3]) };
    const writeText = vi.fn(async (_text: string) => { throw new Error("Host clipboard must not be written"); });
    const readText = vi.fn(async () => { throw new Error("Host clipboard must not be read"); });
    const clipboard = { writeText, readText, formats: hostFormats };
    Object.defineProperty(clipboard, "writeText", { configurable: true, enumerable: false, writable: false, value: writeText });
    const descriptor = Object.getOwnPropertyDescriptor(clipboard, "writeText");
    vi.stubGlobal("navigator", { clipboard });
    const { page, dispose } = fakePage();
    const operation = withIsolatedClipboard(page, async (readCapturedText) => {
      expect(await readCapturedText()).toBe("");
      await clipboard.writeText("selected output");
      expect(await readCapturedText()).toBe("selected output");
      if (fail) throw new Error("copy assertion failed");
      return "copied";
    });
    if (fail) await expect(operation).rejects.toThrow("copy assertion failed");
    else await expect(operation).resolves.toBe("copied");
    expect(Object.getOwnPropertyDescriptor(clipboard, "writeText")).toEqual(descriptor);
    expect(clipboard.formats).toBe(hostFormats);
    expect(writeText).not.toHaveBeenCalled();
    expect(readText).not.toHaveBeenCalled();
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("removes the temporary own property when writeText was inherited", async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    const clipboard = Object.create({ writeText }) as { writeText: typeof writeText };
    vi.stubGlobal("navigator", { clipboard });
    await withIsolatedClipboard(fakePage().page, async (readText) => {
      await clipboard.writeText("copied through the renderer API");
      expect(await readText()).toBe("copied through the renderer API");
    });
    expect(Object.hasOwn(clipboard, "writeText")).toBe(false);
    expect(clipboard.writeText).toBe(writeText);
    expect(writeText).not.toHaveBeenCalled();
  });
});
