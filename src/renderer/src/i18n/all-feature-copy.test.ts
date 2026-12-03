import { describe, expect, it } from "vitest";
import { APPLICATION_LANGUAGES, type ApplicationLanguage } from "../../../shared/application-settings-contracts";
import { rdpValidationCopy } from "./rdp-validation-copy";
import { rdpWindowCopyKeys, rdpWindowText } from "./rdp-window-copy";
import { sessionCommonCopyKeys, sessionCommonText } from "./session-common-copy";
import { sessionTerminalCopyKeys, sessionTerminalText } from "./session-terminal-copy";
import { sessionWorkbenchCopyKeys, sessionWorkbenchText } from "./session-workbench-copy";
import { sessionWorkspaceCopyKeys, sessionWorkspaceText } from "./session-workspace-copy";
import { shellCopyKeys, shellText } from "./shell-copy";
import { updateCopyKeys, updateText } from "./shell-update-copy";

type Catalog = Record<ApplicationLanguage, Record<string, string>>;

function isStringRecord(value: unknown): value is Record<string, string> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && Object.values(value).every((entry) => typeof entry === "string");
}

function isCatalog(value: unknown): value is Catalog {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const entries = value as Record<string, unknown>;
  return APPLICATION_LANGUAGES.every(({ id }) => isStringRecord(entries[id]));
}

function shape(catalog: Record<string, string>): [string, string[]][] {
  return Object.entries(catalog).sort(([left], [right]) => left.localeCompare(right, "en")).map(([key, value]) => {
    expect(value.trim(), key).not.toBe("");
    return [key, [...value.matchAll(/\{[a-zA-Z]+\}/gu)].map(([placeholder]) => placeholder).sort()];
  });
}

function keyedCatalog<Key extends string>(keys: readonly Key[], read: (language: ApplicationLanguage, key: Key) => string): Catalog {
  return Object.fromEntries(APPLICATION_LANGUAGES.map(({ id }) => [
    id,
    Object.fromEntries(keys.map((key) => [key, read(id, key)])),
  ])) as Catalog;
}

describe("application feature copy", () => {
  it("keeps every exported language catalog complete", () => {
    const modules = import.meta.glob<Record<string, unknown>>("./*-copy.ts", { eager: true });
    const catalogs = Object.entries(modules).flatMap(([path, exports]) =>
      Object.entries(exports).filter(([, value]) => isCatalog(value)).map(([name, value]) => ({
        name: `${path}:${name}`,
        value: value as Catalog,
      })),
    );

    expect(catalogs.length).toBeGreaterThan(25);
    for (const { name, value } of catalogs) {
      for (const { id } of APPLICATION_LANGUAGES) {
        expect(shape(value[id]), `${name} (${id})`).toEqual(shape(value.en));
      }
    }
  });

  it("keeps keyed copy and validation messages aligned", () => {
    const catalogs = [
      keyedCatalog(shellCopyKeys, shellText),
      keyedCatalog(updateCopyKeys, updateText),
      keyedCatalog(sessionCommonCopyKeys, sessionCommonText),
      keyedCatalog(sessionWorkbenchCopyKeys, sessionWorkbenchText),
      keyedCatalog(sessionWorkspaceCopyKeys, sessionWorkspaceText),
      keyedCatalog(sessionTerminalCopyKeys, sessionTerminalText),
      keyedCatalog(rdpWindowCopyKeys, rdpWindowText),
      {
        en: rdpValidationCopy("en"), de: rdpValidationCopy("de"), es: rdpValidationCopy("es"),
        fr: rdpValidationCopy("fr"), ja: rdpValidationCopy("ja"), "pt-BR": rdpValidationCopy("pt-BR"),
        uk: rdpValidationCopy("uk"),
      } satisfies Catalog,
    ];
    for (const catalog of catalogs) {
      for (const { id } of APPLICATION_LANGUAGES) {
        expect(shape(catalog[id]), id).toEqual(shape(catalog.en));
      }
    }
  });
});
