import { describe, expect, it } from "vitest";

import { APPLICATION_LANGUAGES } from "../../../shared/application-settings-contracts";
import { MANAGED_SOFTWARE_COPY, localizedManagedSoftwareMessage, managedSoftwareText } from "./managed-software-copy";

const placeholders = (value: string): string[] => [...value.matchAll(/\{[a-zA-Z]+\}/gu)].map(([match]) => match).sort();

describe("managed software translations", () => {
  it.each(APPLICATION_LANGUAGES)("covers every phrase and placeholder in $label", ({ id }) => {
    for (const phrase of Object.keys(MANAGED_SOFTWARE_COPY.en) as (keyof typeof MANAGED_SOFTWARE_COPY.en)[]) {
      const translated = MANAGED_SOFTWARE_COPY[id][phrase];
      expect(translated?.trim(), `${id}: ${phrase}`).toBeTruthy();
      expect(placeholders(translated ?? ""), `${id}: ${phrase}`).toEqual(placeholders(phrase));
    }
  });

  it("substitutes deployment details in the selected locale", () => {
    expect(managedSoftwareText("de", "Selected domains: {domains}.", { domains: "example.com" }))
      .toBe("Ausgewählte Domains: example.com.");
    expect(managedSoftwareText("pt-BR", "Selected domains: {domains}.", { domains: "example.com" }))
      .toBe("Domínios selecionados: example.com.");
  });

  it("translates main process progress while preserving technical values", () => {
    expect(localizedManagedSoftwareMessage("de", "Waiting for public DNS propagation (check 2)"))
      .toBe("Warten auf DNS-Verteilung (Prüfung 2)");
    expect(localizedManagedSoftwareMessage("pt-BR", "Creating A record for c2.example.com"))
      .toBe("Criando registro A para c2.example.com");
    expect(localizedManagedSoftwareMessage("pt-BR", "Public ingress is ready on TCP 80 and 443"))
      .toBe("A entrada pública está pronta em TCP 80 e 443");
    expect(localizedManagedSoftwareMessage("de", "SSH connection timed out at 203.0.113.10"))
      .toBe("SSH connection timed out at 203.0.113.10");
  });
});
