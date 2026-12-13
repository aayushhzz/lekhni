import { describe, expect, it } from "vitest";
import { computeLine } from "../domain/tax";
import { emptyLedger, issueBill } from "../ledger/ledger";
import { buildPurchaseBill } from "../purchases/purchases";
import { buildCaExportPack } from "./caPack";
import { buildStatementDocument, renderStatementText } from "../pdf/statementPdf";

describe("CA export pack & customer statement", () => {
  it("generates GSTR-1, Purchase ITC, Party Aging CSVs and GST Summary JSON", () => {
    const c = computeLine({
      qtyBase: 2, perUnitBase: 1, unitPricePaise: 50000, taxRatePercent: 18, intraState: true, priceIncludesTax: false,
    });
    let ledger = emptyLedger();
    ledger = issueBill(ledger, {
      shopId: "s1",
      billId: "b1",
      entryId: "e1",
      prefix: "ME",
      fy: "2026-27",
      kind: "credit",
      customerId: "c1",
      lines: [{
        itemName: "MCB", qty: 2, unit: "pc", qtyBase: 2, perUnitBase: 1,
        unitPricePaise: 50000, taxRatePercent: 18,
        taxablePaise: c.taxablePaise, taxPaise: c.taxPaise, linePaise: c.linePaise,
      }],
      totalPaise: c.linePaise,
      createdAt: "2026-12-01T10:00:00+05:30",
      confirmedByUser: true,
    });

    const p1 = buildPurchaseBill({
      id: "p1", shopId: "s1", supplierName: "Anchor", supplierGstin: "27AABCU9603R1ZM",
      invoiceNumber: "A-12", invoiceDate: "2026-12-02", shopStateCode: "27",
      lines: [{ itemName: "MCB Stock", taxablePaise: 40000, taxRatePercent: 18 }],
      createdAt: "2026-12-02T10:00:00+05:30",
    });

    const pack = buildCaExportPack({
      shopName: "Mehta Electricals",
      gstin: "27AABCM1234F1Z5",
      regime: "regular",
      ledger,
      purchases: [p1],
      customers: [{ id: "c1", name: "Ramesh Builders" }],
      creditRules: { c1: { creditLimitPaise: 150000, maxOverdueDays: 30 } },
      nowIso: "2026-12-13T10:00:00+05:30",
    });

    expect(pack.gstr1SalesCsv).toContain("ME/2026-27/0001");
    expect(pack.purchaseItcCsv).toContain("27AABCU9603R1ZM");
    expect(pack.partyAgingCsv).toContain("Ramesh Builders");
    const summary = JSON.parse(pack.gstSummaryJson);
    expect(summary.gstSummaryINR.outputTotalTax).toBe("180.00");
    expect(summary.gstSummaryINR.eligibleItcTotal).toBe("72.00");
    expect(summary.gstSummaryINR.netGstPayable).toBe("108.00");
  });

  it("builds customer party statement with opening, running, and closing balance", () => {
    const c = computeLine({
      qtyBase: 1, perUnitBase: 1, unitPricePaise: 50000, taxRatePercent: 18, intraState: true, priceIncludesTax: false,
    });
    let ledger = emptyLedger();
    ledger = issueBill(ledger, {
      shopId: "s1",
      billId: "b1",
      entryId: "e1",
      prefix: "ME",
      fy: "2026-27",
      kind: "credit",
      customerId: "c1",
      lines: [{
        itemName: "Wire", qty: 1, unit: "pc", qtyBase: 1, perUnitBase: 1,
        unitPricePaise: 50000, taxRatePercent: 18,
        taxablePaise: c.taxablePaise, taxPaise: c.taxPaise, linePaise: c.linePaise,
      }],
      totalPaise: c.linePaise,
      createdAt: "2026-12-01T10:00:00+05:30",
      confirmedByUser: true,
    });

    const doc = buildStatementDocument({
      shop: { name: "Mehta Electricals", address: "Pune", phone: "9876543210", gstin: "27AABCM1234F1Z5", upiId: "mehta@okaxis" },
      ledger,
      customerId: "c1",
      customerName: "Ramesh Builders",
      customerPhone: "9811122233",
      fromDate: "2026-12-01",
      toDate: "2026-12-13",
      nowIso: "2026-12-13T12:00:00+05:30",
    });

    expect(doc.closingBalancePaise).toBe(59000);
    expect(doc.rows).toHaveLength(1);
    const txt = renderStatementText(doc);
    expect(txt).toContain("Ramesh Builders");
    expect(txt).toContain("mehta@okaxis");
  });
});
