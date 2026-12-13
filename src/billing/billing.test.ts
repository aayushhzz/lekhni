import { describe, expect, it } from "vitest";
import { computeLine } from "../domain/tax";
import { perUnitBase, toBase } from "../domain/units";
import { cancelBill, emptyLedger, issueBill } from "../ledger/ledger";
import type { Bill, BillLine } from "../ledger/types";
import { amountInWords } from "./words";
import { isValidUpiId, upiPayLink } from "./upi";
import { buildBillDocument, isIntraState, renderBillText, type CustomerForBill, type ShopProfile } from "./bill";

const regular: ShopProfile = {
  name: "Sharma Kirana",
  address: "Lajpat Nagar, Delhi",
  phone: "9999900000",
  gstin: "07AAAAA0000A1Z5",
  stateCode: "07",
  regime: "regular",
  upiId: "sharma@examplebank",
};
const noCustomer: CustomerForBill = { name: null, phone: null, phoneConsent: false, stateCode: null };

function makeLine(name: string, qty: number, unit: string, unitPricePaise: number, taxRatePercent: number | null, intraState = true): BillLine {
  const u = toBase(qty, unit);
  const pu = perUnitBase(unit);
  if (!u || pu === null) throw new Error(`bad unit ${unit}`);
  const t = computeLine({ qtyBase: u.qtyBase, perUnitBase: pu, unitPricePaise, taxRatePercent, intraState });
  return { itemName: name, qty, unit, qtyBase: u.qtyBase, perUnitBase: pu, unitPricePaise, taxRatePercent, taxablePaise: t.taxablePaise, taxPaise: t.taxPaise, linePaise: t.linePaise };
}

function issue(lines: BillLine[], intraState = true): Bill {
  const totalPaise = lines.reduce((s, l) => s + l.linePaise, 0);
  const state = issueBill(emptyLedger(), {
    shopId: "shop-1", billId: "bill-1", entryId: "entry-1", prefix: "KB", fy: "2026-27",
    kind: "cash", customerId: null, lines, totalPaise,
    createdAt: "2026-11-29T10:30:00+05:30", confirmedByUser: true, intraState,
  });
  return state.bills[0];
}

const atta = () => makeLine("Atta", 5, "kg", 30000, 5);   // ₹300/kg, 5 kg = ₹1,500, GST 5%

describe("amountInWords (K07 §1)", () => {
  it.each([
    [0, "Zero rupees only"],
    [100, "One rupee only"],
    [1100, "Eleven rupees only"],
    [10000, "One hundred rupees only"],
    [10100, "One hundred one rupees only"],
    [12000000, "One lakh twenty thousand rupees only"],
    [1000000000, "One crore rupees only"],
    [10000000000, "Ten crore rupees only"],
    [100000000000, "One hundred crore rupees only"],
    [12345678900, "Twelve crore thirty four lakh fifty six thousand seven hundred eighty nine rupees only"],
    [50, "Fifty paise only"],
    [115, "One rupee and fifteen paise only"],
  ])("%i paise → %s", (paise, words) => {
    expect(amountInWords(paise)).toBe(words);
  });

  it("refuses negative or non-integer amounts", () => {
    expect(() => amountInWords(-1)).toThrow(RangeError);
    expect(() => amountInWords(1.5)).toThrow(RangeError);
  });
});

describe("tax split on bills (K07 §1)", () => {
  it("intra-state: CGST and SGST halves, totals add up", () => {
    const doc = buildBillDocument({ shop: regular, bill: issue([atta()]), customer: noCustomer, hsnByItem: { Atta: "1101" } });
    expect(doc.intraState).toBe(true);
    expect(doc.totals).toEqual({ taxablePaise: 150000, cgstPaise: 3750, sgstPaise: 3750, igstPaise: 0, taxPaise: 7500, totalPaise: 157500 });
    const text = renderBillText(doc);
    expect(text).toContain("CGST ₹37.50, SGST ₹37.50");
    expect(text).toContain("Total: ₹1,575.00");
    expect(text).toContain("In words: One thousand five hundred seventy five rupees only");
  });

  it("inter-state: IGST only", () => {
    const bill = issue([makeLine("Atta", 5, "kg", 30000, 5, false)], false);
    const doc = buildBillDocument({
      shop: regular, bill, customer: { ...noCustomer, stateCode: "27" }, hsnByItem: { Atta: "1101" },
    });
    expect(doc.intraState).toBe(false);
    expect(doc.totals.igstPaise).toBe(7500);
    expect(doc.totals.cgstPaise + doc.totals.sgstPaise).toBe(0);
    expect(renderBillText(doc)).toContain("IGST ₹75.00");
  });

  it("odd paisa goes to SGST", () => {
    const line = makeLine("Pen", 1, "pc", 1000, 0.5);
    expect(line.taxPaise).toBe(5);
    const doc = buildBillDocument({ shop: regular, bill: issue([line]), customer: noCustomer, hsnByItem: { Pen: "9608" } });
    expect(doc.lines[0].cgstPaise).toBe(2);
    expect(doc.lines[0].sgstPaise).toBe(3);
  });

  it("unknown customer state is treated as within the shop's state", () => {
    expect(isIntraState("07", null)).toBe(true);
    expect(isIntraState("07", "07")).toBe(true);
    expect(isIntraState("07", "27")).toBe(false);
  });

  it("a stored line that does not match the tax rules is refused", () => {
    const bill = issue([atta()]);
    const bad = { ...bill, lines: [{ ...bill.lines[0], taxPaise: 7501, linePaise: 157501 }], totalPaise: 157501 };
    expect(() => buildBillDocument({ shop: regular, bill: bad, customer: noCustomer, hsnByItem: {} })).toThrow(/tax rules/);
  });

  it("a bill total that differs from the line sum is refused", () => {
    const bill = issue([atta()]);
    expect(() => buildBillDocument({ shop: regular, bill: { ...bill, totalPaise: 1 }, customer: noCustomer, hsnByItem: {} })).toThrow(/differs/);
  });
});

describe("GST-ready marking (K07 §2, L5)", () => {
  it("is GST-ready only with GSTIN, rate and HSN on every line", () => {
    const doc = buildBillDocument({ shop: regular, bill: issue([atta()]), customer: noCustomer, hsnByItem: { Atta: "1101" } });
    expect(doc.gst).toEqual({ ready: true, reasons: [] });
  });

  it("a missing HSN is not GST-ready", () => {
    const doc = buildBillDocument({ shop: regular, bill: issue([atta()]), customer: noCustomer, hsnByItem: {} });
    expect(doc.gst.ready).toBe(false);
    expect(doc.gst.reasons).toEqual(["HSN not set for Atta"]);
  });

  it("a missing tax rate shows 'tax not set' and is not GST-ready", () => {
    const biscuit = makeLine("Biscuit", 2, "pc", 1000, null);
    const doc = buildBillDocument({ shop: regular, bill: issue([atta(), biscuit]), customer: noCustomer, hsnByItem: { Atta: "1101", Biscuit: "1905" } });
    expect(doc.gst.ready).toBe(false);
    expect(doc.gst.reasons).toEqual(["tax not set for Biscuit"]);
    expect(doc.footer).toContain("tax not set for some items");
    const text = renderBillText(doc);
    expect(text).toContain("Tax: tax not set");
    expect(doc.totals.totalPaise).toBe(157500 + 2000);
  });

  it("a regular shop without GSTIN is not GST-ready", () => {
    const doc = buildBillDocument({ shop: { ...regular, gstin: null }, bill: issue([atta()]), customer: noCustomer, hsnByItem: { Atta: "1101" } });
    expect(doc.gst.reasons).toEqual(["GSTIN not set"]);
    expect(renderBillText(doc)).not.toContain("GSTIN:");
  });
});

describe("unregistered and composition shops (K07 §1)", () => {
  const untaxed = () => makeLine("Atta", 5, "kg", 30000, null);

  it("unregistered: no tax columns, footer says not a GST invoice, never GST-ready", () => {
    const doc = buildBillDocument({
      shop: { ...regular, regime: "unregistered", gstin: null }, bill: issue([untaxed()]), customer: noCustomer, hsnByItem: {},
    });
    expect(doc.taxColumns).toBe(false);
    expect(doc.footer).toEqual(["Bill (not a GST invoice)"]);
    expect(doc.gst.ready).toBe(false);
    const text = renderBillText(doc);
    expect(text).not.toMatch(/GST \d|CGST|IGST|tax not set/);
    expect(text).toContain("Total: ₹1,500.00");
  });

  it("composition: footer says tax not charged", () => {
    const doc = buildBillDocument({
      shop: { ...regular, regime: "composition", gstin: null }, bill: issue([untaxed()]), customer: noCustomer, hsnByItem: {},
    });
    expect(doc.footer).toEqual(["Composition dealer — tax not charged"]);
    expect(doc.gst.ready).toBe(false);
  });

  it.each(["unregistered", "composition"] as const)("%s: each line rounds to the paisa and the total is the sum of rounded lines", (regime) => {
    // 0.25 kg at ₹123.45/kg = 3086.25 paise → 3086; plus 5 kg at ₹300/kg = 150000 paise.
    const doc = buildBillDocument({
      shop: { ...regular, regime, gstin: null },
      bill: issue([makeLine("Dal", 0.25, "kg", 12345, null), untaxed()]),
      customer: noCustomer,
      hsnByItem: {},
    });
    expect(doc.lines[0].linePaise).toBe(3086);
    expect(doc.totals.totalPaise).toBe(153086);
    expect(doc.totals.taxPaise).toBe(0);
    expect(renderBillText(doc)).toContain("Total: ₹1,530.86");
  });

  it("refuses a bill that carries tax when the shop is not registered", () => {
    expect(() => buildBillDocument({
      shop: { ...regular, regime: "composition" }, bill: issue([atta()]), customer: noCustomer, hsnByItem: {},
    })).toThrow(/no tax rate/);
  });
});

describe("customer phone and consent (L8)", () => {
  it("prints the phone only with recorded consent", () => {
    const bill = issue([atta()]);
    const withoutConsent = buildBillDocument({
      shop: regular, bill, customer: { name: "Ravi", phone: "9123456789", phoneConsent: false, stateCode: null }, hsnByItem: {},
    });
    expect(renderBillText(withoutConsent)).not.toContain("9123456789");
    const withConsent = buildBillDocument({
      shop: regular, bill, customer: { name: "Ravi", phone: "9123456789", phoneConsent: true, stateCode: null }, hsnByItem: {},
    });
    expect(renderBillText(withConsent)).toContain("Customer: Ravi (9123456789)");
  });
});

describe("UPI payment request (K07 §4)", () => {
  it("builds the exact link with the amount in two decimals", () => {
    const doc = buildBillDocument({ shop: regular, bill: issue([atta()]), customer: noCustomer, hsnByItem: {} });
    expect(doc.upiLink).toBe(
      "upi://pay?pa=sharma%40examplebank&pn=Sharma%20Kirana&am=1575.00&tn=KB%2F2026-27%2F0001&cu=INR",
    );
  });

  it("encodes the shop name, including & and Devanagari", () => {
    const link = upiPayLink({ upiId: "a.b@okbank", payeeName: "Ram & Sons, दुकान", amountPaise: 50, billNumber: "KB/2026-27/0007" });
    expect(link).toContain("pn=Ram%20%26%20Sons%2C%20%E0%A4%A6%E0%A5%81%E0%A4%95%E0%A4%BE%E0%A4%A8");
    expect(link).toContain("am=0.50");
  });

  it("is not offered when the shop has no UPI ID, or the bill is cancelled", () => {
    const doc = buildBillDocument({ shop: { ...regular, upiId: null }, bill: issue([atta()]), customer: noCustomer, hsnByItem: {} });
    expect(doc.upiLink).toBeNull();
  });

  it("refuses an invalid UPI ID and a zero amount", () => {
    expect(isValidUpiId("no-at-sign")).toBe(false);
    expect(() => upiPayLink({ upiId: "bad id@", payeeName: "X", amountPaise: 100, billNumber: "N" })).toThrow(RangeError);
    expect(() => upiPayLink({ upiId: "ok@bank", payeeName: "X", amountPaise: 0, billNumber: "N" })).toThrow(RangeError);
  });
});

describe("bill identity and cancellation (K07 §1, §5)", () => {
  it("shows the bill number, date and time as passed in", () => {
    const doc = buildBillDocument({ shop: regular, bill: issue([atta()]), customer: noCustomer, hsnByItem: {} });
    expect(doc.number).toBe("KB/2026-27/0001");
    expect(renderBillText(doc)).toContain("Bill KB/2026-27/0001  29-11-2026 10:30");
  });

  it("a cancelled bill keeps its number, shows the reason and has no UPI request", () => {
    const issued = issue([atta()]);
    const state = cancelBill(
      { entries: [{ id: "entry-1", shopId: "shop-1", customerId: null, kind: "cash_sale", amountPaise: 157500, reversesEntryId: null, confirmedByUser: true, billId: "bill-1", createdAt: "2026-11-29T10:30:00+05:30", source: "text", note: null }], bills: [issued] },
      { billId: "bill-1", reversalId: "rev-1", reason: "wrong item", createdAt: "2026-11-29T11:00:00+05:30", confirmedByUser: true },
    );
    const doc = buildBillDocument({ shop: regular, bill: state.bills[0], customer: noCustomer, hsnByItem: {} });
    expect(doc.status).toBe("cancelled");
    expect(doc.number).toBe("KB/2026-27/0001");
    expect(doc.upiLink).toBeNull();
    expect(renderBillText(doc)).toContain("CANCELLED: wrong item");
  });

  it("no rendered bill uses the forbidden words (CLAUDE.md rule 9)", () => {
    const docs = [
      buildBillDocument({ shop: regular, bill: issue([atta()]), customer: { name: "Ravi", phone: "9123456789", phoneConsent: true, stateCode: null }, hsnByItem: {} }),
      buildBillDocument({ shop: { ...regular, regime: "unregistered", gstin: null }, bill: issue([makeLine("Atta", 5, "kg", 30000, null)]), customer: noCustomer, hsnByItem: {} }),
    ];
    for (const d of docs) {
      expect(renderBillText(d).toLowerCase()).not.toMatch(/submitted|filed|approved|guaranteed/);
    }
  });
});
