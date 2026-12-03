import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { APPLICATION_LANGUAGES } from "../../../shared/application-settings-contracts";
import { ApplicationLocaleProvider } from "./ApplicationLocaleProvider";
import {
  CLOUD_DEPLOYMENT_TOP_COPY,
  cloudDeploymentTopText,
  useCloudDeploymentTopText,
  type CloudDeploymentTopPhrase,
} from "./cloud-deployment-top-copy";

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{[a-zA-Z]+\}/gu)].map(([placeholder]) => placeholder).sort();
}

function Preview(): React.JSX.Element {
  const t = useCloudDeploymentTopText();
  return <p>{t("New Deployment")}</p>;
}

describe("Cloud Deployment overview translations", () => {
  it.each(APPLICATION_LANGUAGES)("covers every phrase and placeholder in $label", ({ id }) => {
    const phrases = Object.keys(CLOUD_DEPLOYMENT_TOP_COPY.en) as CloudDeploymentTopPhrase[];
    for (const phrase of phrases) {
      const translated = cloudDeploymentTopText(id, phrase);
      expect(translated.trim(), `${id}: ${phrase}`).not.toBe("");
      expect(placeholders(translated), `${id}: ${phrase}`).toEqual(placeholders(phrase));
      if (phrase.includes("Sliver")) expect(translated, `${id}: ${phrase}`).toContain("Sliver");
    }
  });

  it("switches Brazilian Portuguese and German copy with the locale provider", () => {
    const view = render(<ApplicationLocaleProvider language="pt-BR"><Preview /></ApplicationLocaleProvider>);
    expect(screen.getByText("Nova implantação")).toBeInTheDocument();
    view.rerender(<ApplicationLocaleProvider language="de"><Preview /></ApplicationLocaleProvider>);
    expect(screen.getByText("Neue Bereitstellung")).toBeInTheDocument();
    expect(cloudDeploymentTopText("de", "{name} is connected to its Sliver server.", { name: "gpu-1" }))
      .toContain("gpu-1 ist mit seinem Sliver-Server verbunden.");
  });
});
