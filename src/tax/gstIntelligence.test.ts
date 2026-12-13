import { describe, expect, it } from "vitest";
import { computeLine } from "../domain/tax";
import { emptyLedger, issueBill } from "../ledger/ledger";
import { buildPurchaseBill } from "../purchases/purchases";
import { buildGstIntelligence } from "./gstIntelligence";

describe("GST Intelligence for CA Value", () => {
  it("computes rate slabs, HSN summary, and CA readiness score", () => {
    const c = computeLine({
      qtyBase: 2, perUnitBase: 1, unitPricePaise: 50000, taxRatePercent: 18, intraState: true, priceIncludesTax: false,
    });
    let ledger = emptyLedger();
    ledger = issueBill(ledger, {
      shopId: "s1", billId: "b1", entryId: "e1", prefix: "ME", fy: "2026-27",
      kind: "credit", customerId: "c1",
      lines: [{
        itemName: "Copper Wire", qty: 2, unit: "pc", qtyBase: 2, perUnitBase: 1,
        unitPricePaise: 50000, taxRatePercent: 18,
        taxablePaise: c.taxablePaise, taxPaise: c.taxPaise, linePaise: c.linePaise,
      }],
      totalPaise: c.linePaise, createdAt: "2026-12-05T10:00:00+05:30", confirmedByUser: true,
    });

    const p1 = buildPurchaseBill({
      id: "p1", shopId: "s1", supplierName: "Havells", supplierGstin: "27AABCU9603R1ZM",
      invoiceNumber: "H-1", invoiceDate: "2026-12-06",
      lines: [{ itemName: "Copper Wire", hsn: "8544", taxablePaise: 40000, taxRatePercent: 18 }],
      createdAt: "2026-12-06T10:00:00+05:30",
    });

    const report = buildGstIntelligence({
      ledger,
      purchases: [p1],
      items: [{ name: "Copper Wire", aliases: [], unit: "pc", defaultPaise: 50000, taxRatePercent: 18, hsn: "8544" }],
      regime: "regular",
      nowIso: "2026-12-13T12:00:00+05:30",
    });

    expect(report.readinessScore).toBe(100);
    expect(report.byRate[0].rateLabel).toBe("18%");
    expect(report.byRate[0].outputTaxPaise).toBe(18000);
    expect(report.byRate[0].inputItcPaise).toBe(7200);
    expect(report.hsnSummary[0].hsn).toBe("8544");
  });
});
