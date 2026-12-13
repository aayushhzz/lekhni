import { describe, expect, it } from "vitest";
import { PRESET_SEEDS } from "./presetSeeds";
import { taxConfigVerified, TAX_CONFIG } from "./tax";

describe("preset seed values (CLAUDE.md rule 5)", () => {
  it("are flagged unreviewed: verifiedOn is null and the note says they are demo values", () => {
    expect(PRESET_SEEDS.verifiedOn).toBeNull();
    expect(PRESET_SEEDS.note).toMatch(/Illustrative demo values/);
  });

  it("never claim a verified rate: the seed tax config still refuses until a person verifies it", () => {
    expect(taxConfigVerified(TAX_CONFIG)).toBe(false);
  });

  it("keep tax rate null (tax not set) or a rate, never a missing or non-integer value", () => {
    for (const items of Object.values(PRESET_SEEDS.items)) {
      for (const it of items) {
        expect(it.taxRatePercent === null || Number.isInteger(it.taxRatePercent)).toBe(true);
        expect(Number.isInteger(it.defaultPaise)).toBe(true);
        expect(it.name.length).toBeGreaterThan(0);
        expect(it.unit.length).toBeGreaterThan(0);
      }
    }
  });
});
