import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { APPLICATION_LANGUAGES, type ApplicationLanguage } from "../../../shared/application-settings-contracts";
import { ApplicationLocaleProvider } from "./ApplicationLocaleProvider";
import { CLOUD_CREDENTIAL_COPY, useCloudCredentialText } from "./cloud-credential-copy";
import { CLOUD_DEPLOYMENT_TAIL_COPY, useCloudDeploymentTailText } from "./cloud-deployment-tail-copy";

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{[a-zA-Z]+\}/gu)].map(([placeholder]) => placeholder).sort();
}

function expectCompleteCatalog(catalog: Readonly<Record<ApplicationLanguage, Readonly<Record<string, string>>>>, language: ApplicationLanguage): void {
  for (const phrase of Object.keys(catalog.en)) {
    const translated = catalog[language][phrase];
    expect(translated?.trim(), `${language}: ${phrase}`).toBeTruthy();
    expect(placeholders(translated ?? ""), `${language}: ${phrase}`).toEqual(placeholders(phrase));
  }
}

function Preview(): React.JSX.Element {
  const firewall = useCloudDeploymentTailText();
  const credential = useCloudCredentialText();
  return <>
    <p>{firewall("Firewall rule invalid")}</p>
    <p>{credential("Credential saved")}</p>
  </>;
}

describe("Cloud Deployment tail translations", () => {
  it.each(APPLICATION_LANGUAGES)("covers every phrase and placeholder in $label", ({ id }) => {
    expectCompleteCatalog(CLOUD_DEPLOYMENT_TAIL_COPY, id);
    expectCompleteCatalog(CLOUD_CREDENTIAL_COPY, id);
  });

  it("updates firewall and credential copy when the language changes", () => {
    const view = render(<ApplicationLocaleProvider language="de"><Preview /></ApplicationLocaleProvider>);
    expect(screen.getByText("Ungültige Firewallregel")).toBeInTheDocument();
    expect(screen.getByText("Anmeldeinformationen gespeichert")).toBeInTheDocument();

    view.rerender(<ApplicationLocaleProvider language="pt-BR"><Preview /></ApplicationLocaleProvider>);
    expect(screen.getByText("Regra de firewall inválida")).toBeInTheDocument();
    expect(screen.getByText("Credencial salva")).toBeInTheDocument();
  });
});
