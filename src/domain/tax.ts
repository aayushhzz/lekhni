// K02 §5 and K07 §1. GST arithmetic for one bill line, in integer paise (L1).
// Quantities are integer base units (g, ml or pc), so taxable value is exact before the single rounding step.
// Rate and HSN come from the shop's item table only (L5). A null rate means "tax not set", never a default.

export interface LineInput {
  qtyBase: number;         // quantity in base units (g, ml or pc), integer
  perUnitBase: number;     // base units in one sold unit: 1000 for kg, 12 for dozen, 1 for pc
  unitPricePaise: number;  // price per sold unit, integer paise
  taxRatePercent: number | null;
  intraState: boolean;     // true: CGST + SGST, false: IGST
  /**
   * true: unitPricePaise is the MRP, which already includes tax (MRP-priced retail items, K14 §2).
   * The line total is the MRP times quantity, and the taxable value is back-calculated from it.
   */
  priceIncludesTax?: boolean;
}

export interface LineTax {
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  taxPaise: number;
  linePaise: number;       // taxable + tax, always equal
  taxNotSet: boolean;      // true when the item has no rate (bill is not GST-ready)
}

/** Exact half-up integer division for non-negative BigInts: round(num / den). */
function divHalfUp(num: bigint, den: bigint): number {
  const res = Number((num * 2n + den) / (2n * den));
  if (!Number.isSafeInteger(res)) throw new RangeError("money computation overflowed safe integer paise");
  return res;
}

/** Exact decimal string to rational BigInt pair (e.g. 2.5 → [25n, 10n]). */
function decimalToRational(rate: number): [bigint, bigint] {
  const s = rate.toString();
  if (s.includes("e") || s.includes("E")) {
    const fixed = rate.toFixed(10).replace(/0+$/, "").replace(/\.$/, "");
    return decimalToRational(Number(fixed));
  }
  const dot = s.indexOf(".");
  if (dot === -1) return [BigInt(s), 1n];
  const decimals = s.length - dot - 1;
  return [BigInt(s.replace(".", "")), 10n ** BigInt(decimals)];
}

/**
 * Pre-tax value of a tax-inclusive total (K14 §2): round(total × 100 / (100 + rate)), half-up, integer maths only.
 * Tax is then total − taxable, so the line always adds up to the MRP exactly.
 */
export function taxableFromInclusive(totalPaise: number, taxRatePercent: number): number {
  if (!Number.isSafeInteger(totalPaise) || totalPaise < 0) throw new RangeError("total must be integer paise >= 0");
  if (!Number.isFinite(taxRatePercent) || taxRatePercent < 0 || taxRatePercent > 100) throw new RangeError("tax rate must be 0 to 100");
  const [rateNum, rateDen] = decimalToRational(taxRatePercent);
  // total × 100 × den / (100 × den + num)
  return divHalfUp(BigInt(totalPaise) * 100n * rateDen, 100n * rateDen + rateNum);
}

export function computeLine(input: LineInput): LineTax {
  const { qtyBase, perUnitBase, unitPricePaise, taxRatePercent, intraState, priceIncludesTax = false } = input;
  if (!Number.isSafeInteger(qtyBase) || qtyBase < 0) throw new RangeError("quantity must be a non-negative whole number of base units");
  if (!Number.isSafeInteger(perUnitBase) || perUnitBase <= 0) throw new RangeError("base units per unit must be a positive whole number");
  if (!Number.isSafeInteger(unitPricePaise) || unitPricePaise < 0) throw new RangeError("price must be integer paise >= 0");

  const amountPaise = divHalfUp(BigInt(qtyBase) * BigInt(unitPricePaise), BigInt(perUnitBase));
  if (taxRatePercent === null) {
    return { taxablePaise: amountPaise, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, taxPaise: 0, linePaise: amountPaise, taxNotSet: true };
  }
  if (!Number.isFinite(taxRatePercent) || taxRatePercent < 0 || taxRatePercent > 100) {
    throw new RangeError("tax rate must be 0 to 100");
  }

  let taxablePaise: number;
  let taxPaise: number;
  if (priceIncludesTax) {
    // MRP-inclusive: the total is the price, and the tax is the part of it above the back-calculated taxable value.
    taxablePaise = taxableFromInclusive(amountPaise, taxRatePercent);
    taxPaise = amountPaise - taxablePaise;
  } else {
    taxablePaise = amountPaise;
    const [rateNum, rateDen] = decimalToRational(taxRatePercent);
    taxPaise = divHalfUp(BigInt(taxablePaise) * rateNum, 100n * rateDen);
  }
  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;
  if (intraState) {
    // Equal halves are not always possible in paise. An odd paisa goes to SGST (K02 §5, accountant to confirm).
    cgstPaise = Math.floor(taxPaise / 2);
    sgstPaise = taxPaise - cgstPaise;
  } else {
    igstPaise = taxPaise;
  }
  const linePaise = taxablePaise + taxPaise;
  if (!Number.isSafeInteger(linePaise)) throw new RangeError("line total overflowed safe integer paise");
  return { taxablePaise, cgstPaise, sgstPaise, igstPaise, taxPaise, linePaise, taxNotSet: false };
}
