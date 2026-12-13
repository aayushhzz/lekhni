import { describe, expect, it } from "vitest";
import { computeLine } from "../domain/tax";
import { cancelBill, emptyLedger, issueBill } from "../ledger/ledger";
import { buildPurchaseBill } from "../purchases/purchases";
import { computeLiveStock } from "./stock";

describe("automatic stock & inventory deduction", () => {
  it("deducts on issued sales bills, increments on stock purchases, and restores on bill cancel", () => {
    const c = computeLine({
      qtyBase: 6, perUnitBase: 1, unitPricePaise: 10000, taxRatePercent: 18, intraState: true, priceIncludesTax: false,
    });
    let ledger = emptyLedger();
    ledger = issueBill(ledger, {
      shopId: "s1", billId: "b1", entryId: "e1", prefix: "ME", fy: "2026-27",
      kind: "cash", customerId: null,
      lines: [{
        itemName: "Copper Wire", qty: 6, unit: "packet", qtyBase: 6, perUnitBase: 1,
        unitPricePaise: 10000, taxRatePercent: 18,
        taxablePaise: c.taxablePaise, taxPaise: c.taxPaise, linePaise: c.linePaise,
      }],
      totalPaise: c.linePaise, createdAt: "2026-12-10T10:00:00+05:30", confirmedByUser: true,
    });

    const p = buildPurchaseBill({
      id: "p1", shopId: "s1", supplierName: "Havells", supplierGstin: "27AABCU9603R1ZM",
      invoiceNumber: "H-1", invoiceDate: "2026-12-09", category: "stock",
      lines: [{ itemName: "Copper Wire", qty: 10, taxablePaise: 50000, taxRatePercent: 18 }],
      createdAt: "2026-12-09T10:00:00+05:30",
    });

    const summary = computeLiveStock({
      items: [{ name: "Copper Wire", aliases: [], unit: "packet", defaultPaise: 10000, taxRatePercent: 18, hsn: "8544" }],
      ledger,
      purchases: [p],
      openingStock: { "copper wire": 0 },
      lowStockThreshold: 5,
    });

    expect(summary.rows[0].availableQty).toBe(4);
    expect(summary.rows[0].status).toBe("low");
    expect(summary.lowStockCount).toBe(1);

    // Cancel bill restores stock to 10
    ledger = cancelBill(ledger, {
      billId: "b1", reversalId: "r1", reason: "wrong qty", createdAt: "2026-12-11T10:00:00+05:30", confirmedByUser: true,
    });
    const afterCancel = computeLiveStock({
      items: [{ name: "Copper Wire", aliases: [], unit: "packet", defaultPaise: 10000, taxRatePercent: 18, hsn: "8544" }],
      ledger,
      purchases: [p],
      openingStock: { "copper wire": 0 },
      lowStockThreshold: 5,
    });
    expect(afterCancel.rows[0].availableQty).toBe(10);
    expect(afterCancel.rows[0].status).toBe("ok");
  });
});
