// Regression tests for the review fixes: direct bill-entry reversal (I8), single shop (I9), value-based I1.
import { describe, expect, it } from "vitest";
import { checkBills, checkLedger, checkSingleShop, type LedgerEntry } from "./invariants";
import { cancelBill, emptyLedger, issueBill, LedgerError, reverseEntry } from "./ledger";

const line = { itemName: "atta", qty: 1, unit: "kg", qtyBase: 1000, perUnitBase: 1000, unitPricePaise: 12000, taxRatePercent: null, taxablePaise: 12000, taxPaise: 0, linePaise: 12000 };
const bill = (s: ReturnType<typeof emptyLedger>, shopId: string, id: string) =>
  issueBill(s, { shopId, billId: `b-${id}`, entryId: id, prefix: "KB", fy: "2026-27", kind: "credit", customerId: "c1", lines: [line], totalPaise: 12000, createdAt: "2026-11-29T10:00:00+05:30", confirmedByUser: true });

describe("I8: a bill's entry is undone only through cancellation", () => {
  it("refuses a direct reversal of a bill's entry", () => {
    const s = bill(emptyLedger(), "s1", "e1");
    expect(() => reverseEntry(s, { reversalId: "e2", entryId: "e1", createdAt: "2026-11-29T10:00:00+05:30", confirmedByUser: true })).toThrow(LedgerError);
  });
  it("cancellation still works and keeps the bill and entry consistent", () => {
    const s = cancelBill(bill(emptyLedger(), "s1", "e1"), { billId: "b-e1", reversalId: "e2", reason: "wrong", createdAt: "2026-11-29T10:00:00+05:30", confirmedByUser: true });
    expect(checkBills(s.bills, s.entries)).toEqual([]);
  });
  it("detects an issued bill whose entry was reversed, and a cancelled bill whose entry is live", () => {
    const s = bill(emptyLedger(), "s1", "e1");
    const reversedBehindBack: LedgerEntry[] = [...s.entries, { id: "e2", customerId: "c1", kind: "reversal", amountPaise: -12000, reversesEntryId: "e1", confirmedByUser: true }];
    expect(checkBills(s.bills, reversedBehindBack).join()).toMatch(/I8 bill .* issued but its entry was reversed/);
    expect(checkBills([{ ...s.bills[0], status: "cancelled" }], s.entries).join()).toMatch(/cancelled but its entry is live/);
  });
});

describe("I9: one shop per ledger", () => {
  it("refuses a bill from a second shop", () => {
    const s = bill(emptyLedger(), "s1", "e1");
    expect(() => bill(s, "s2", "e2")).toThrow(/I9/);
  });
  it("flags a mixed state", () => {
    expect(checkSingleShop(["s1", "s2"])).toHaveLength(1);
    expect(checkSingleShop(["s1", "s1"])).toEqual([]);
  });
});

describe("I1 value comparison", () => {
  it("an unchanged ledger passes and a changed amount is flagged, without JSON", () => {
    const s = bill(emptyLedger(), "s1", "e1");
    expect(checkLedger(s.entries, s.entries)).toEqual([]);
    expect(checkLedger(s.entries, [{ ...s.entries[0], amountPaise: 1 }]).join()).toMatch(/I1 entry e1 changed/);
  });
});
