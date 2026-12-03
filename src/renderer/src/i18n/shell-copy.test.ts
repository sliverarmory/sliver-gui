import { describe, expect, it } from "vitest";

import { APPLICATION_LANGUAGES } from "../../../shared/application-settings-contracts";
import { shellCopyKeys, shellText } from "./shell-copy";
import { updateCopyKeys, updateText } from "./shell-update-copy";

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{[a-zA-Z]+\}/gu)].map(([placeholder]) => placeholder).sort();
}

describe("application shell translation catalogs", () => {
  it.each(APPLICATION_LANGUAGES)("provides the same named values for every $label message", ({ id }) => {
    for (const key of shellCopyKeys) {
      const translated = shellText(id, key);
      expect(translated.trim(), `shell.${key} (${id})`).not.toBe("");
      expect(placeholders(translated), `shell.${key} (${id})`).toEqual(placeholders(shellText("en", key)));
    }
    for (const key of updateCopyKeys) {
      const translated = updateText(id, key);
      expect(translated.trim(), `update.${key} (${id})`).not.toBe("");
      expect(placeholders(translated), `update.${key} (${id})`).toEqual(placeholders(updateText("en", key)));
    }
  });
});
