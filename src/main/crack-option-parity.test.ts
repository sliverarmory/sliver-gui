// @vitest-environment node

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CRACK_OPTION_DEFINITIONS } from "../shared/crack-options.js";
import { CRACK_OPTION_FIELDS } from "./crack-option-fields.js";

interface PinnedOption {
  name: string;
  type: string;
  usage: string;
  default: string;
}

interface PinnedManifest {
  commands: Array<{ id: string; options: PinnedOption[] }>;
}

const manifest = JSON.parse(readFileSync(join(import.meta.dirname, "../../docs/operator-parity.generated.json"), "utf8")) as PinnedManifest;
const pinnedOptions = manifest.commands.find((command) => command.id === "server.crack")?.options;

describe("pinned crack option parity", () => {
  it("keeps the advanced option catalog aligned with every pinned console flag", () => {
    expect(pinnedOptions).toBeDefined();
    expect(CRACK_OPTION_DEFINITIONS).toHaveLength(155);
    expect(CRACK_OPTION_DEFINITIONS.map(({ name, type, usage, default: defaultValue, deprecated }) => ({
      name,
      type,
      usage,
      default: defaultValue,
      deprecated,
    }))).toEqual(pinnedOptions!.map(({ name, type, usage, default: defaultValue }) => ({
      name,
      type,
      usage,
      default: defaultValue,
      deprecated: usage.includes("deprecated"),
    })));
  });

  it("maps each advanced option to a reviewed protobuf field or timeout control", () => {
    const names = CRACK_OPTION_DEFINITIONS.map((option) => option.name).sort();
    expect(Object.keys(CRACK_OPTION_FIELDS).sort()).toEqual(names);
    expect(Object.entries(CRACK_OPTION_FIELDS).filter(([, field]) => field === null)).toEqual([["timeout", null]]);
  });
});
