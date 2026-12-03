import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { APPLICATION_LANGUAGES } from "../../../shared/application-settings-contracts";
import { ApplicationLocaleProvider } from "./ApplicationLocaleProvider";
import {
  CLOUD_DEPLOYMENT_MIDDLE_COPY,
  cloudDeploymentMiddleText,
  useCloudDeploymentMiddleText,
  type CloudDeploymentMiddlePhrase,
} from "./cloud-deployment-middle-copy";

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{[a-zA-Z]+\}/gu)].map(([placeholder]) => placeholder).sort();
}

function Preview(): React.JSX.Element {
  const t = useCloudDeploymentMiddleText();
  return <p>{t("Choose a supported EC2 instance type.")}</p>;
}

describe("Cloud Deployment provisioning translations", () => {
  it.each(APPLICATION_LANGUAGES)("covers every phrase and placeholder in $label", ({ id }) => {
    const phrases = Object.keys(CLOUD_DEPLOYMENT_MIDDLE_COPY.en) as CloudDeploymentMiddlePhrase[];
    for (const phrase of phrases) {
      const translated = cloudDeploymentMiddleText(id, phrase);
      expect(translated.trim(), `${id}: ${phrase}`).not.toBe("");
      expect(placeholders(translated), `${id}: ${phrase}`).toEqual(placeholders(phrase));
    }
  });

  it("updates validation copy when Brazilian Portuguese or German is selected", () => {
    const view = render(<ApplicationLocaleProvider language="pt-BR"><Preview /></ApplicationLocaleProvider>);
    expect(screen.getByText("Escolha um tipo de instância EC2 compatível.")).toBeInTheDocument();
    view.rerender(<ApplicationLocaleProvider language="de"><Preview /></ApplicationLocaleProvider>);
    expect(screen.getByText("Wählen Sie einen unterstützten EC2-Instanztyp aus.")).toBeInTheDocument();
    expect(cloudDeploymentMiddleText("de", "Choose a {provider} credential.", { provider: "AWS" }))
      .toBe("Wählen Sie eine AWS-Anmeldeinformation aus.");
    expect(cloudDeploymentMiddleText("pt-BR", "Azure deployments require SSH port {port}.", { port: "22" }))
      .toBe("As implantações do Azure exigem a porta SSH 22.");
  });
});
