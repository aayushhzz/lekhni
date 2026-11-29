// K14 §2. MRP-inclusive pricing: the taxable value is back-calculated from the MRP in integer paise (L1).
import { describe, expect, it } from "vitest";
import { computeLine, taxableFromInclusive } from "./tax";

describe("taxableFromInclusive (integer back-calculation)", () => {
  it("backs out 5% from a ₹90 MRP line to ₹85.71 taxable, half-up", () => {
    expect(taxableFromInclusive(9000, 5)).toBe(8571);
  });
  it("gives back the whole amount at 0% and the amount itself at no tax", () => {
    expect(taxableFromInclusive(12345, 0)).toBe(12345);
  });
  it("handles a fractional rate without floats", () => {
    // 10000 × 100 / 102.5 = 9756.097… → 9756
    expect(taxableFromInclusive(10000, 2.5)).toBe(9756);
  });
  it("refuses bad input", () => {
    expect(() => taxableFromInclusive(-1, 5)).toThrow(RangeError);
    expect(() => taxableFromInclusive(100, 101)).toThrow(RangeError);
  });
});

describe("computeLine with priceIncludesTax", () => {
  it("line total equals MRP × qty exactly, and tax is the difference", () => {
    // 2 kg at ₹45/kg MRP, 5%
    const l = computeLine({ qtyBase: 2000, perUnitBase: 1000, unitPricePaise: 4500, taxRatePercent: 5, intraState: true, priceIncludesTax: true });
    expect(l.linePaise).toBe(9000);
    expect(l.taxablePaise).toBe(8571);
    expect(l.taxPaise).toBe(429);
    expect(l.taxablePaise + l.taxPaise).toBe(l.linePaise);
    expect(l.cgstPaise + l.sgstPaise).toBe(429);
    expect(l.cgstPaise).toBe(214); // odd paisa goes to SGST (K02 §5)
  });

  it("without the flag the same price is pre-tax and tax is added on top", () => {
    const l = computeLine({ qtyBase: 2000, perUnitBase: 1000, unitPricePaise: 4500, taxRatePercent: 5, intraState: true });
    expect(l.linePaise).toBe(9450);
  });

  it("with no tax rate the MRP is the taxable value and tax is not set", () => {
    const l = computeLine({ qtyBase: 500, perUnitBase: 1000, unitPricePaise: 4500, taxRatePercent: null, intraState: true, priceIncludesTax: true });
    expect(l.taxNotSet).toBe(true);
    expect(l.linePaise).toBe(2250);
    expect(l.taxablePaise).toBe(2250);
  });
});
