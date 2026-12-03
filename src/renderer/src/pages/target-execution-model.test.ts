import { describe, expect, it } from "vitest";

import {
  executionActionPresentation,
  executionCategoryPresentation,
  executionRiskLabel,
} from "./target-execution-model";

describe("target execution presentation localization", () => {
  it("localizes category, action, description, and risk copy without changing IDs", () => {
    const germanCategory = executionCategoryPresentation("process", "de");
    expect(germanCategory.id).toBe("process");
    expect(germanCategory.label).toBe("Prozess");
    expect(germanCategory.description).toContain("Programme starten");

    const brazilianAction = executionActionPresentation("execution.process", "pt-BR");
    expect(brazilianAction.category).toBe("process");
    expect(brazilianAction.label).toBe("Executar processo");
    expect(brazilianAction.description).toContain("Inicie um programa");
    expect(executionRiskLabel("read-only", "pt-BR")).toBe("Somente leitura");
  });
});
