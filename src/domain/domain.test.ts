import { describe, expect, it } from "vitest";
import { formatINR } from "./money";
import { wordsToPaise } from "./numberWords";
import { toBase, unitInfo } from "./units";
import { computeLine } from "./tax";
import { taxConfigVerified, TAX_CONFIG } from "../config/tax";

describe("formatINR (K02 §1)", () => {
  it("uses Indian grouping and hides paise on whole rupees", () => {
    expect(formatINR(0)).toBe("₹0");
    expect(formatINR(500)).toBe("₹5");
    expect(formatINR(12000000)).toBe("₹1,20,000");
    expect(formatINR(12345678)).toBe("₹1,23,456.78");
    expect(formatINR(123450)).toBe("₹1,234.50");
  });
  it("shows paise when asked (bills)", () => {
    expect(formatINR(12000, { alwaysPaise: true })).toBe("₹120.00");
  });
  it("shows a sign for negative entries", () => {
    expect(formatINR(-5000)).toBe("-₹50");
  });
  it("refuses a non-integer or unsafe-integer amount", () => {
    expect(() => formatINR(1234.5)).toThrow(RangeError);
    expect(() => formatINR(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
    expect(() => formatINR(1e23)).toThrow(RangeError);
  });
});

describe("wordsToPaise (K02 §2)", () => {
  it.each([
    ["dedh sau", 15000],
    ["dhai sau", 25000],
    ["paune do sau", 17500],
    ["ek hazaar", 100000],
    ["dhai lakh", 25000000],
    ["sawa lakh", 12500000],
    ["pachas", 5000],
    ["sau", 10000],
    ["pachhattar", 7500],
    ["chhihattar", 7600],
    ["nabbe", 9000],
    ["sau rupaye", 10000],
    ["ढाई सौ रुपये", 25000],
    ["paune hazaar", 75000],
    ["hazaar do sau", 120000],
  ])("%s = %i paise", (text, paise) => {
    expect(wordsToPaise(text)).toBe(paise);
  });

  it("returns null for anything it cannot read exactly (never guesses)", () => {
    expect(wordsToPaise("xyz")).toBeNull();
    expect(wordsToPaise("")).toBeNull();
    expect(wordsToPaise("paune")).toBeNull();
    expect(wordsToPaise("paune paune do")).toBeNull();
  });
});

describe("units (K02 §3)", () => {
  it("converts to base units", () => {
    expect(toBase(2, "kg")).toEqual({ base: "g", qtyBase: 2000 });
    expect(toBase(0.5, "kilo")).toEqual({ base: "g", qtyBase: 500 });
    expect(toBase(1, "quintal")).toEqual({ base: "g", qtyBase: 100000 });
    expect(toBase(3, "l")).toEqual({ base: "ml", qtyBase: 3000 });
    expect(toBase(1, "dozen")).toEqual({ base: "pc", qtyBase: 12 });
  });
  it("converts exact decimal weights cleanly despite IEEE-754 float noise", () => {
    expect(toBase(1.005, "kg")).toEqual({ base: "g", qtyBase: 1005 });
    expect(toBase(0.07, "quintal")).toEqual({ base: "g", qtyBase: 7000 });
    expect(toBase(0.29, "quintal")).toEqual({ base: "g", qtyBase: 29000 });
    expect(toBase(0.55, "quintal")).toEqual({ base: "g", qtyBase: 55000 });
  });
  it("returns null for unknown units and unrepresentable quantities", () => {
    expect(toBase(1, "bori")).toBeNull();
    expect(toBase(0.0001, "g")).toBeNull();
    expect(toBase(Number.NaN, "kg")).toBeNull();
    expect(toBase(-1, "kg")).toBeNull();
  });
  it("normalises aliases", () => {
    expect(unitInfo("किलो")?.canonical).toBe("kg");
    expect(unitInfo("litre")?.canonical).toBe("l");
  });
});

describe("computeLine (K02 §5, K07 §1)", () => {
  const kg = (kgs: number, price: number, rate: number | null, intraState = true) =>
    computeLine({ qtyBase: Math.round(kgs * 1000), perUnitBase: 1000, unitPricePaise: price, taxRatePercent: rate, intraState });

  it("splits intra-state tax into CGST and SGST", () => {
    expect(kg(2, 6000, 5)).toMatchObject({ taxablePaise: 12000, taxPaise: 600, cgstPaise: 300, sgstPaise: 300, igstPaise: 0, linePaise: 12600, taxNotSet: false });
  });
  it("uses IGST for inter-state", () => {
    expect(kg(2, 6000, 5, false)).toMatchObject({ igstPaise: 600, cgstPaise: 0, sgstPaise: 0 });
  });
  it("gives the odd paisa to SGST so the halves add up", () => {
    const r = kg(1, 1020, 5);
    expect(r.taxPaise).toBe(51);
    expect(r.cgstPaise).toBe(25);
    expect(r.sgstPaise).toBe(26);
  });
  it("rounds half up on an exact .5 (145 g at 100 paise per kg = 14.5 paise → 15)", () => {
    expect(computeLine({ qtyBase: 145, perUnitBase: 1000, unitPricePaise: 100, taxRatePercent: 0, intraState: true }).taxablePaise).toBe(15);
  });
  it("prices by count units (a dozen is 12 pieces)", () => {
    expect(computeLine({ qtyBase: 24, perUnitBase: 12, unitPricePaise: 1200, taxRatePercent: 18, intraState: true })).toMatchObject({ taxablePaise: 2400, taxPaise: 432 });
  });
  it("marks tax as not set when there is no rate (L5), and never invents one", () => {
    expect(kg(1, 1000, null)).toMatchObject({ taxNotSet: true, taxPaise: 0, linePaise: 1000 });
  });
  it("refuses bad inputs including NaN and Infinity tax rates", () => {
    expect(() => kg(1, 10.5, 5)).toThrow(RangeError);
    expect(() => kg(1, 10, 150)).toThrow(RangeError);
    expect(() => kg(1, 10000, Number.NaN)).toThrow(RangeError);
    expect(() => kg(1, 10000, Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => computeLine({ qtyBase: 1.5, perUnitBase: 1000, unitPricePaise: 10, taxRatePercent: 5, intraState: true })).toThrow(RangeError);
  });
  it("supports fractional GST rates with exact half-up integer arithmetic", () => {
    expect(computeLine({ qtyBase: 1000, perUnitBase: 1000, unitPricePaise: 2000, taxRatePercent: 0.25, intraState: true }))
      .toMatchObject({ taxablePaise: 2000, taxPaise: 5, cgstPaise: 2, sgstPaise: 3, linePaise: 2005 });
  });
});

describe("tax config (K02 §5, L5)", () => {
  it("every threshold has a source and a verifiedOn field", () => {
    for (const [name, v] of Object.entries(TAX_CONFIG)) {
      expect(v.source.length, name).toBeGreaterThan(0);
      expect("verifiedOn" in v, name).toBe(true);
      expect(Number.isInteger(v.value), name).toBe(true);
    }
  });
  it("is NOT verified yet, so the release gate stays pending (G1)", () => {
    expect(taxConfigVerified()).toBe(false);
  });
  it("rejects invalid dates and dates older than 180 days", () => {
    const valid = { a: { value: 100, source: "s", verifiedOn: "2026-10-01" } };
    expect(taxConfigVerified(valid, { asOf: "2026-11-29" })).toBe(true);
    expect(taxConfigVerified({ a: { value: 100, source: "s", verifiedOn: "not-a-date" } })).toBe(false);
    expect(taxConfigVerified({ a: { value: 100, source: "s", verifiedOn: "2026-02-31" } })).toBe(false);
    expect(taxConfigVerified({ a: { value: 100, source: "s", verifiedOn: "2026-01-01" } }, { asOf: "2026-11-29" })).toBe(false);
    expect(taxConfigVerified({ a: { value: 100, source: "s", verifiedOn: "2026-12-15" } }, { asOf: "2026-11-29" })).toBe(false);
  });
});
