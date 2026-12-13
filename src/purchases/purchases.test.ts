import { describe, expect, it } from "vitest";
import { computeLine } from "../domain/tax";
import { emptyLedger, issueBill } from "../ledger/ledger";
import { buildPurchaseBill, computeGstPosition, isValidGstin } from "./purchases";

describe("purchases & GST ITC engine", () => {
  it("validates Indian GSTIN format", () => {
    expect(isValidGstin("27AABCU9603R1ZM")).toBe(true);
    expect(isValidGstin("27abc")).toBe(false);
    expect(isValidGstin(null)).toBe(false);
  });

  it("computes Net GST Payable and Blocked ITC accurately in integer paise", () => {
    const c = computeLine({
      qtyBase: 1, perUnitBase: 1, unitPricePaise: 100000, taxRatePercent: 18, intraState: true, priceIncludesTax: false,
    });
    let ledger = emptyLedger();
    ledger = issueBill(ledger, {
      shopId: "s1",
      billId: "b1",
      entryId: "e1",
      prefix: "INV",
      fy: "2026-27",
      kind: "credit",
      customerId: "c1",
      lines: [{
        itemName: "Wire", qty: 1, unit: "pc", qtyBase: 1, perUnitBase: 1,
        unitPricePaise: 100000, taxRatePercent: 18,
        taxablePaise: c.taxablePaise, taxPaise: c.taxPaise, linePaise: c.linePaise,
      }],
      totalPaise: c.linePaise,
      createdAt: "2026-12-01T10:00:00+05:30",
      confirmedByUser: true,
    });

    const p1 = buildPurchaseBill({
      id: "p1",
      shopId: "s1",
      supplierName: "Havells Distributor",
      supplierGstin: "27AABCU9603R1ZM",
      invoiceNumber: "HD-101",
      invoiceDate: "2026-12-02",
      shopStateCode: "27",
      lines: [{ itemName: "Cable", taxablePaise: 50000, taxRatePercent: 18 }],
      createdAt: "2026-12-02T11:00:00+05:30",
    });

    const p2NoGstin = buildPurchaseBill({
      id: "p2",
      shopId: "s1",
      supplierName: "Local Hardware",
      supplierGstin: null,
      invoiceNumber: "LH-9",
      invoiceDate: "2026-12-03",
      shopStateCode: "27",
      lines: [{ itemName: "Tape", taxablePaise: 10000, taxRatePercent: 18 }],
      createdAt: "2026-12-03T11:00:00+05:30",
    });

    const pos = computeGstPosition(ledger, [p1, p2NoGstin], "regular");
    expect(pos.outputTaxPaise).toBe(18000);
    expect(pos.eligibleItcPaise).toBe(9000);
    expect(pos.blockedItcPaise).toBe(1800);
    expect(pos.blockedItcInvoices).toHaveLength(1);
    expect(pos.netGstPayablePaise).toBe(9000);
    expect(pos.itcCarryForwardPaise).toBe(0);
  });

  it("handles inter-state IGST on purchase bills when supplier state differs", () => {
    const p = buildPurchaseBill({
      id: "p3",
      shopId: "s1",
      supplierName: "Delhi Wholesaler",
      supplierGstin: "07AABCU9603R1ZM",
      invoiceNumber: "DW-44",
      invoiceDate: "2026-12-05",
      shopStateCode: "27",
      lines: [{ itemName: "Switchgear", taxablePaise: 20000, taxRatePercent: 18 }],
      createdAt: "2026-12-05T11:00:00+05:30",
    });
    expect(p.intraState).toBe(false);
    expect(p.lines[0].igstPaise).toBe(3600);
    expect(p.lines[0].cgstPaise).toBe(0);
    expect(p.itcEligible).toBe(true);
  });
});
