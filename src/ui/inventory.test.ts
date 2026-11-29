// K14 §2. Item import: validation, preview, and the rule that tax and HSN from a file need a confirm (L5).
import { describe, expect, it } from "vitest";
import { itemsFromImport, parseImportFile } from "./inventory";
import { LABELS } from "./labels";

const CSV = "name,unit,mrp,tax,hsn\nAtta,kg,45,5,1101\nTel,l,140,,\nBad unit,box,10,5,\nBad mrp,pc,abc,,\nBad hsn,pc,10,5,12\nBad tax,pc,10,999,";

describe("regular (GST-registered) shop import", () => {
  it("validates each row and flags the ones that cannot be imported", () => {
    const p = parseImportFile(CSV, "regular");
    expect(p.ready).toBe(2);
    expect(p.flagged).toBe(4);
    expect(p.rows.find((r) => r.name === "Bad unit")?.problems).toEqual(["unit"]);
    expect(p.rows.find((r) => r.name === "Bad mrp")?.problems).toEqual(["mrp"]);
    expect(p.rows.find((r) => r.name === "Bad hsn")?.problems).toEqual(["hsn"]);
    expect(p.rows.find((r) => r.name === "Bad tax")?.problems).toEqual(["tax"]);
  });

  it("keeps MRP in paise and reads tax and HSN only into the preview", () => {
    const atta = parseImportFile(CSV, "regular").rows[0];
    expect(atta).toMatchObject({ name: "Atta", unit: "kg", mrpPaise: 4500, taxRatePercent: 5, hsn: "1101" });
  });

  it("does not store tax or HSN until the shopkeeper confirms", () => {
    const p = parseImportFile(CSV, "regular");
    const notConfirmed = itemsFromImport(p.rows, "regular", false);
    expect(notConfirmed.map((i) => [i.name, i.taxRatePercent, i.hsn, i.defaultPaise])).toEqual([
      ["Atta", null, null, 4500],
      ["Tel", null, null, 14000],
    ]);
    const confirmed = itemsFromImport(p.rows, "regular", true);
    expect(confirmed[0]).toMatchObject({ taxRatePercent: 5, hsn: "1101" });
    expect(confirmed[1].taxRatePercent).toBeNull(); // blank tax stays "tax not set" (L5)
  });
});

describe("unregistered and composition shops never get tax fields", () => {
  it.each(["unregistered", "composition"] as const)("%s: the tax and HSN columns are ignored", (status) => {
    const p = parseImportFile(CSV, status);
    expect(p.rows.every((r) => r.taxRatePercent === null && r.hsn === null)).toBe(true);
    // "Bad tax" and "Bad hsn" are not problems here: those columns are not used for this shop
    expect(p.rows.find((r) => r.name === "Bad tax")?.problems).toEqual([]);
    expect(p.rows.find((r) => r.name === "Bad hsn")?.problems).toEqual([]);
    const items = itemsFromImport(p.rows, status, true);
    expect(items.every((i) => i.taxRatePercent === null && i.hsn === null)).toBe(true);
  });
});

describe("JSON upload and empty input", () => {
  it("reads a JSON array the same way", () => {
    const p = parseImportFile(JSON.stringify([{ name: "Cheeni", unit: "kg", mrp: "48.50", gst: "5" }]), "regular");
    expect(p.rows[0]).toMatchObject({ name: "Cheeni", mrpPaise: 4850, taxRatePercent: 5, problems: [] });
  });

  it("returns nothing for an empty file", () => {
    expect(parseImportFile("   ", "regular")).toEqual({ rows: [], ready: 0, flagged: 0 });
  });
});

describe("import labels", () => {
  it("every import label exists in all three languages", () => {
    for (const key of Object.keys(LABELS).filter((k) => k.startsWith("import_") || k.startsWith("prob_"))) {
      const v = LABELS[key as keyof typeof LABELS];
      expect(v.hi, key).not.toBe("");
      expect(v.hinglish, key).not.toBe("");
      expect(v.en, key).not.toBe("");
    }
  });
});
