import { describe, expect, it } from "vitest";
import { APPLICATION_LANGUAGES, type ApplicationLanguage } from "../../../shared/application-settings-contracts";
import { BUILDS_COPY } from "./builds-copy";
import { CREDENTIALS_COPY } from "./credentials-copy";
import { FEATURE_LANGUAGE_ORDER } from "./feature-catalog";
import { GENERATE_COPY } from "./generate-copy";
import { LISTENER_ENDPOINT_COPY } from "./listener-endpoint-copy";
import { LOOT_COPY } from "./loot-copy";
import { OVERVIEW_COPY } from "./overview-copy";
import { TARGET_OPERATION_COPY } from "./target-operation-copy";
import { TARGET_TASK_COPY } from "./target-task-copy";
import { TARGETS_COPY } from "./targets-copy";
import { TOPOLOGY_COPY } from "./topology-copy";
import { TOPOLOGY_DESCRIPTION_COPY } from "./topology-description-copy";
import { TOPOLOGY_EXPRESSION_COPY } from "../topology/topology-localization";
import { TOPOLOGY_NOTICE_COPY } from "./topology-notice-copy";
import { TOPOLOGY_PHRASES } from "./topology-phrases";
import { TOPOLOGY_PROPERTY_COPY } from "./topology-property-copy";

function shape(catalog: Record<string, string>): [string, string[]][] {
  return Object.entries(catalog).sort(([left], [right]) => left.localeCompare(right, "en")).map(([key, value]) => {
    expect(value.trim(), key).not.toBe("");
    return [key, [...value.matchAll(/\{[a-zA-Z]+\}/gu)].map(([placeholder]) => placeholder).sort()];
  });
}

describe("page feature catalogs", () => {
  it("tracks every application language in the feature row order", () => {
    expect(FEATURE_LANGUAGE_ORDER).toEqual(APPLICATION_LANGUAGES.map(({ id }) => id));
  });

  it.each(APPLICATION_LANGUAGES)("preserves page copy keys and placeholders in $label", ({ id }) => {
    const language = id as ApplicationLanguage;
    for (const catalogs of [BUILDS_COPY, CREDENTIALS_COPY, GENERATE_COPY, LISTENER_ENDPOINT_COPY, LOOT_COPY, OVERVIEW_COPY, TARGET_OPERATION_COPY, TARGET_TASK_COPY, TARGETS_COPY, TOPOLOGY_COPY, TOPOLOGY_DESCRIPTION_COPY, TOPOLOGY_EXPRESSION_COPY, TOPOLOGY_NOTICE_COPY, TOPOLOGY_PHRASES, TOPOLOGY_PROPERTY_COPY]) {
      expect(shape(catalogs[language])).toEqual(shape(catalogs.en));
    }
  });
});
