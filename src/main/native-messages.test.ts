// @vitest-environment node

import { describe, expect, it } from "vitest";
import { APPLICATION_LANGUAGES } from "../shared/application-settings-contracts.js";
import { formatNativeMessage, nativeMessagesForLanguage } from "./native-messages.js";

const placeholders = (message: string): string[] =>
  [...message.matchAll(/\{[a-zA-Z]+\}/gu)].map(([name]) => name).sort();

describe("native application messages", () => {
  it.each(APPLICATION_LANGUAGES)("provides complete labels and matching placeholders for $label", ({ id }) => {
    const english = nativeMessagesForLanguage("en");
    const catalog = nativeMessagesForLanguage(id);
    expect(Object.keys(catalog).sort()).toEqual(Object.keys(english).sort());
    for (const [key, value] of Object.entries(catalog)) {
      expect(value.trim(), key).not.toBe("");
      expect(placeholders(value), key).toEqual(placeholders(english[key as keyof typeof english]));
    }
  });

  it("formats only named values", () => {
    expect(formatNativeMessage("Tab {number}: {name}", { number: 2, name: "host-{other}" }))
      .toBe("Tab 2: host-{other}");
  });
});
