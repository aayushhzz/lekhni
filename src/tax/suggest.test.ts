import { describe, expect, it } from "vitest";
import { CBIC_SNAPSHOT, resolveItemTax, suggestTaxRate, taxRateToSave, type Snapshot } from "./suggest";
import { addItem } from "../shop/shop";
import { computeLine } from "../domain/tax";
import type { Actor } from "../auth/writes";

const owner: Actor = { role: "owner", shopId: "s1", memberId: "m1" };

describe("suggestTaxRate: HSN and name matches", () => {
  it("matches an item by its HSN heading and cites the source and read date", () => {
    const s = suggestTaxRate({ name: "Toor", hsn: "1006" });
    expect(s).not.toBeNull();
    expect(s!.matchedBy).toBe("hsn");
    expect(s!.gstPercent).toBe(5);
    expect(s!.sourceUrl).toMatch(/^https:\/\/courier\.cbic\.gov\.in\//);
    expect(s!.readOn).toBe("2026-12-13");
    expect(s!.condition).toBe("pre-packaged and labelled");
  });

  it("uses the longest matching HSN prefix", () => {
    const snap: Snapshot = { ...CBIC_SNAPSHOT, rows: [
      { ...CBIC_SNAPSHOT.rows[0], hsn: "19", igstPercent: 1 },
      { ...CBIC_SNAPSHOT.rows[0], hsn: "1905", igstPercent: 5 },
    ] };
    expect(suggestTaxRate({ name: "x", hsn: "19059010" }, snap)!.gstPercent).toBe(5);
  });

  it("falls back to a whole-word name match when there is no HSN", () => {
    const s = suggestTaxRate({ name: "Sugar 1 kg" });
    expect(s).not.toBeNull();
    expect(s!.hsn).toBe("1701");
    expect(s!.matchedBy).toBe("name");
  });

  it("does not match inside a longer word", () => {
    expect(suggestTaxRate({ name: "Steak" })).toBeNull();
    expect(suggestTaxRate({ name: "Teapot" })).toBeNull();
  });

  it("returns no suggestion for an item the snapshot does not cover (missing-rate case)", () => {
    expect(suggestTaxRate({ name: "Salt", hsn: "2501" })).toBeNull();
    expect(suggestTaxRate({ name: "Shampoo" })).toBeNull();
    expect(suggestTaxRate({ name: "   " })).toBeNull();
  });

  it("gives each suggestion a 2025 rate and never a rate of its own invention", () => {
    for (const row of CBIC_SNAPSHOT.rows) {
      expect(row.cgstPercent + row.sgstPercent).toBeCloseTo(row.igstPercent, 10);
      expect(row.verifiedOn).toBe(CBIC_SNAPSHOT.verifiedOn);
      expect(CBIC_SNAPSHOT.sources[row.sourceId]?.url).toMatch(/^https:\/\/courier\.cbic\.gov\.in\//);
    }
  });
});

describe("owner confirmation: a suggestion is never saved on its own", () => {
  const sug = suggestTaxRate({ name: "Atta", hsn: "1101" });

  it("saves nothing without confirmation: the rate stays null (tax not set)", () => {
    expect(taxRateToSave({ typedRate: null, suggestion: sug, ownerConfirmed: false })).toBeNull();
    const r = resolveItemTax({ typedRate: null, typedHsn: null, suggestion: sug, ownerConfirmed: false });
    expect(r).toEqual({ taxRatePercent: null, hsn: null, source: "not-set" });
  });

  it("saves the suggested rate and HSN only after confirmation", () => {
    const r = resolveItemTax({ typedRate: null, typedHsn: null, suggestion: sug, ownerConfirmed: true });
    expect(r).toEqual({ taxRatePercent: 5, hsn: "1101", source: "confirmed-suggestion" });
  });

  it("an owner-typed rate is used as typed, whether or not a suggestion exists", () => {
    expect(taxRateToSave({ typedRate: 12, suggestion: sug, ownerConfirmed: false })).toBe(12);
    expect(resolveItemTax({ typedRate: 12, typedHsn: "9999", suggestion: sug, ownerConfirmed: false }))
      .toEqual({ taxRatePercent: 12, hsn: "9999", source: "typed" });
  });

  it("with no suggestion, confirmation cannot invent a rate", () => {
    expect(taxRateToSave({ typedRate: null, suggestion: null, ownerConfirmed: true })).toBeNull();
  });

  it("an item saved without confirmation is not GST-ready (tax not set in the line maths)", () => {
    const items = addItem(owner, [], "regular", { name: "Atta", unit: "kg", taxRatePercent: null, hsn: null });
    expect(items[0].taxRatePercent).toBeNull();
    const line = computeLine({ qtyBase: 1000, perUnitBase: 1000, unitPricePaise: 4000, taxRatePercent: items[0].taxRatePercent, intraState: true });
    expect(line.taxNotSet).toBe(true);
    expect(line.taxPaise).toBe(0);
  });

  it("an item saved after confirmation uses the integer paise GST maths", () => {
    const r = resolveItemTax({ typedRate: null, typedHsn: null, suggestion: sug, ownerConfirmed: true });
    const items = addItem(owner, [], "regular", { name: "Atta", unit: "kg", taxRatePercent: r.taxRatePercent, hsn: r.hsn });
    const line = computeLine({ qtyBase: 2000, perUnitBase: 1000, unitPricePaise: 4000, taxRatePercent: items[0].taxRatePercent, intraState: true });
    expect(line.taxNotSet).toBe(false);
    expect(line.taxablePaise).toBe(8000);
    expect(line.taxPaise).toBe(400);
    expect(line.cgstPaise + line.sgstPaise).toBe(400);
    expect(Number.isInteger(line.linePaise)).toBe(true);
  });
});
