import { describe, expect, it } from "vitest";

import { APPLICATION_LANGUAGES } from "../../../shared/application-settings-contracts";
import { rdpWindowCopyKeys, rdpWindowText } from "./rdp-window-copy";

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{[a-zA-Z]+\}/gu)].map(([placeholder]) => placeholder).sort();
}

describe("RDP window message catalog", () => {
  it.each(APPLICATION_LANGUAGES)("provides complete messages for $label", ({ id }) => {
    for (const key of rdpWindowCopyKeys) {
      const translated = rdpWindowText(id, key);
      expect(translated.trim(), `${key} (${id})`).not.toBe("");
      expect(placeholders(translated), `${key} (${id})`).toEqual(placeholders(rdpWindowText("en", key)));
    }
  });
});
