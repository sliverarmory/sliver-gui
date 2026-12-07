import { describe, expect, it } from "vitest";
import type { ApplicationLanguage } from "../../../shared/application-settings-contracts";
import { sessionCommonCopyKeys, sessionCommonText } from "./session-common-copy";
import { sessionWorkbenchCopyKeys, sessionWorkbenchText } from "./session-workbench-copy";

const languages: ApplicationLanguage[] = ["en", "es", "fr", "ja", "uk", "pt-BR", "de"];

describe("session workspace copy", () => {
  it("provides nonempty copy for every workbench and shared menu key in every language", () => {
    for (const language of languages) {
      for (const key of sessionWorkbenchCopyKeys) expect(sessionWorkbenchText(language, key).trim(), `${language}: ${key}`).not.toBe("");
      for (const key of sessionCommonCopyKeys) expect(sessionCommonText(language, key).trim(), `${language}: ${key}`).not.toBe("");
    }
  });

  it("translates Brazilian Portuguese and German labels while preserving supplied paths", () => {
    expect(sessionWorkbenchText("pt-BR", "fileBrowser")).toBe("Navegador de arquivos");
    expect(sessionWorkbenchText("de", "registryEditor")).toBe("Registrierungseditor");
    expect(sessionWorkbenchText("de", "filesIn", { path: "C:\\Users" })).toContain("C:\\Users");
    expect(sessionCommonText("pt-BR", "interactNewWindow")).toBe("Interagir em nova janela");
  });
});
