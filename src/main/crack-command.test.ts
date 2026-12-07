// @vitest-environment node

import { clientpb } from "sliver-script";
import { describe, expect, it } from "vitest";

import type { CrackRunInput } from "../shared/crack-contracts.js";
import { buildCrackCommand, clearCrackCommandSecrets } from "./crack-command.js";

const credentialId = "80ae1382-e6e2-44d6-a663-537cafb60e74";
const wordlist = `crackfile://wordlist/${"a".repeat(64)}`;

function run(options: CrackRunInput["options"] = {}, overrides: Partial<CrackRunInput> = {}): CrackRunInput {
  return { credentialIds: [credentialId], hashType: clientpb.HashType.MD5, options, ...overrides };
}

describe("pinned crack command mapping", () => {
  it("uses exact credential IDs and ordered operands without silently overriding the hash mode", () => {
    const built = buildCrackCommand(run({ "attack-mode": "straight", input: [wordlist] }));

    expect(built.mode).toBe("job");
    expect(built.command.CredentialIDs).toEqual([credentialId]);
    expect(built.command.HashType).toBe(clientpb.HashType.MD5);
    expect(built.command.HashMode).toBeUndefined();
    expect(built.command.AttackMode).toBe(clientpb.CrackAttackMode.STRAIGHT);
    expect(built.command.PositionalArguments).toEqual([wordlist]);

    const explicitMode = buildCrackCommand(run({ "hash-mode": 100 }));
    expect(explicitMode.command.HashMode).toBe(100);
  });

  it("preserves meaningful zero values, repeated rules, and 64-bit decimal strings", () => {
    const built = buildCrackCommand(run({
      "status-timer": 0,
      "bitmap-min": 0,
      "brain-password": "",
      "rules-file": ["crackfile://rules/" + "b".repeat(64), "-u"],
      skip: "18446744073709551615",
    }));

    expect(built.command.StatusTimerV7).toBe(0);
    expect(built.command.BitmapMinV7).toBe(0);
    expect(built.command.BrainPasswordV7).toBe("");
    expect(built.command.RulesFilesV7.map((item) => Buffer.from(item).toString("utf8"))).toEqual([
      "crackfile://rules/" + "b".repeat(64), "-u",
    ]);
    expect(built.command.Skip).toBe("18446744073709551615");
  });

  it("separates status, backend information, and synchronous Hashcat queries from jobs", () => {
    expect(buildCrackCommand(run({}, { credentialIds: [] })).mode).toBe("dashboard");
    const backend = buildCrackCommand(run({ "backend-info-level": 2 }, { credentialIds: [] }));
    expect(backend.mode).toBe("backend-info");
    expect(backend.backendInfoOnly).toBe(true);
    expect(backend.command.BackendInfoLevel).toBe(2);

    const hashInfo = buildCrackCommand(run({ "hash-info": true }, { credentialIds: [], crackstation: "station-1" }));
    expect(hashInfo.mode).toBe("hash-info");
    expect(hashInfo.command.HashType).toBe(clientpb.HashType.MD5);
    expect(hashInfo.command.Crackstation).toBe("station-1");
    expect(buildCrackCommand(run({ keyspace: true, input: ["?l?l"] }, { credentialIds: [] })).mode).toBe("keyspace");
  });

  it("rejects removed, conflicting, and misplaced options before RPC", () => {
    expect(() => buildCrackCommand(run({ "segment-size": 1 }))).toThrow(/removed/u);
    expect(() => buildCrackCommand(run({ credential: [credentialId] }))).toThrow(/selector/u);
    expect(() => buildCrackCommand(run({ keyspace: true, "total-candidates": true }, { credentialIds: [] }))).toThrow(/one synchronous/u);
    expect(() => buildCrackCommand(run({ lookup: "" }, { credentialIds: [] }))).toThrow(/empty/u);
    expect(() => buildCrackCommand(run({}, { crackstation: "station-1" }))).toThrow(/synchronous/u);
    expect(() => buildCrackCommand(run({ "keyboard-layout-mapping": "layout.map" }))).toThrow(/mapping file/u);
  });

  it("copies bounded local keyboard mappings and clears binary secret fields", () => {
    const source = Buffer.from("layout");
    const built = buildCrackCommand(run({
      "keyboard-layout-mapping": "layout.map",
      stdin: "temporary-input",
      hash: ["temporary-hash"],
      "brain-password": "temporary-password",
    }), source);
    expect(Buffer.from(built.command.KeyboardLayoutMapping).toString("utf8")).toBe("layout");
    expect(built.command.KeyboardLayoutMapping).not.toBe(source);

    clearCrackCommandSecrets(built.command);
    expect([...built.command.KeyboardLayoutMapping]).toEqual(Array.from({ length: source.length }, () => 0));
    expect([...built.command.Stdin]).toEqual(Array.from({ length: "temporary-input".length }, () => 0));
    expect(built.command.Hashes).toEqual([]);
    expect(built.command.BrainPassword).toBe("");
    expect(built.command.BrainPasswordV7).toBeUndefined();
    expect(source.toString("utf8")).toBe("layout");
  });
});
