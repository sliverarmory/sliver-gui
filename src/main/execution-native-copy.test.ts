// @vitest-environment node

import { describe, expect, it } from "vitest";
import { EXECUTION_ARTIFACT_ROLES } from "../shared/execution-contracts.js";
import { executionNativeFileTitle } from "./execution-native-copy.js";

describe("native execution file chooser", () => {
  it("has a title for each artifact in every application language", () => {
    for (const role of EXECUTION_ARTIFACT_ROLES) {
      for (const language of ["en", "de", "es", "fr", "ja", "pt-BR", "uk"]) {
        expect(executionNativeFileTitle(language, role).trim()).not.toBe("");
      }
    }
    expect(executionNativeFileTitle("de", "assembly")).toBe(".NET-Assembly auswählen");
    expect(executionNativeFileTitle("pt-BR", "ssh-private-key")).toBe("Escolher uma chave privada SSH");
    expect(executionNativeFileTitle("unknown", "assembly")).toBe("Choose a .NET assembly");
  });
});
