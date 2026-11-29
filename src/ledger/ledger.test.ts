import { describe, expect, it } from "vitest";
import { checkBillNumbers, checkLedger } from "./invariants";
import { appendEntry, balance, cancelBill, emptyLedger, issueBill, LedgerError, reverseEntry } from "./ledger";
import type { BillLine, LedgerState, StoredEntry } from "./types";

const T = "2026-11-29T10:00:00+05:30";
const line = (itemName: string, linePaise: number): BillLine => ({
  itemName, qty: 1, unit: "kg", qtyBase: 1000, perUnitBase: 1000, unitPricePaise: linePaise,
  taxRatePercent: null, taxablePaise: linePaise, taxPaise: 0, linePaise,
});

function credit(state: LedgerState, id: string, customerId: string, paise: number): LedgerState {
  return issueBill(state, {
    shopId: "s1", billId: `b-${id}`, entryId: id, prefix: "KB", fy: "2026-27", kind: "credit",
    customerId, lines: [line("atta", paise)], totalPaise: paise, createdAt: T, confirmedByUser: true,
  });
}

function payment(state: LedgerState, id: string, customerId: string, paise: number): LedgerState {
  const e: StoredEntry = {
    id, shopId: "s1", customerId, kind: "payment", amountPaise: -paise, reversesEntryId: null,
    confirmedByUser: true, billId: null, createdAt: T, source: "voice", note: null,
  };
  return appendEntry(state, e);
}

describe("ledger balances (K03 §2)", () => {
  it("a credit bill raises the balance; a payment lowers it; a reversal restores it", () => {
    let s = credit(emptyLedger(), "e1", "c1", 12000);
    expect(balance(s, "c1")).toBe(12000);
    s = payment(s, "e2", "c1", 5000);
    expect(balance(s, "c1")).toBe(7000);
    s = reverseEntry(s, { reversalId: "e3", entryId: "e2", createdAt: T, confirmedByUser: true });
    expect(balance(s, "c1")).toBe(12000);
  });

  it("a cash sale never changes a balance", () => {
    const s = issueBill(emptyLedger(), {
      shopId: "s1", billId: "b1", entryId: "e1", prefix: "KB", fy: "2026-27", kind: "cash",
      customerId: "c1", lines: [line("cheeni", 15000)], totalPaise: 15000, createdAt: T, confirmedByUser: true,
    });
    expect(balance(s, "c1")).toBe(0);
    expect(s.entries[0].kind).toBe("cash_sale");
  });

  it("a reversed payment's ledger still explains every rupee", () => {
    const s = reverseEntry(payment(credit(emptyLedger(), "e1", "c1", 12000), "e2", "c1", 5000), { reversalId: "e3", entryId: "e2", createdAt: T, confirmedByUser: true });
    expect(checkLedger([], s.entries)).toEqual([]);
  });
});

describe("reversals (K03 §3)", () => {
  // Plain entries only: a bill's own entry is undone through cancelBill (I8), not reverseEntry.
  it("refuses a second reversal of the same entry", () => {
    const s = payment(emptyLedger(), "p1", "c1", 100);
    const r1 = reverseEntry(s, { reversalId: "p2", entryId: "p1", createdAt: T, confirmedByUser: true });
    expect(() => reverseEntry(r1, { reversalId: "p3", entryId: "p1", createdAt: T, confirmedByUser: true }))
      .toThrow(/already reversed/);
  });
  it("refuses to reverse a reversal, a missing entry, or an unconfirmed reversal", () => {
    const s = payment(emptyLedger(), "p1", "c1", 100);
    const r1 = reverseEntry(s, { reversalId: "p2", entryId: "p1", createdAt: T, confirmedByUser: true });
    expect(() => reverseEntry(r1, { reversalId: "p3", entryId: "p2", createdAt: T, confirmedByUser: true })).toThrow(LedgerError);
    expect(() => reverseEntry(s, { reversalId: "p4", entryId: "nope", createdAt: T, confirmedByUser: true })).toThrow(LedgerError);
    expect(() => reverseEntry(s, { reversalId: "p5", entryId: "p1", createdAt: T, confirmedByUser: false })).toThrow(LedgerError);
  });
});

describe("issuing bills (K03 §4, K02 §6)", () => {
  it("numbers bills in sequence within a financial year", () => {
    let s = credit(emptyLedger(), "e1", "c1", 100);
    s = credit(s, "e2", "c1", 200);
    expect(s.bills.map((b) => b.number)).toEqual(["KB/2026-27/0001", "KB/2026-27/0002"]);
  });

  it("restarts the sequence in a new financial year", () => {
    let s = credit(emptyLedger(), "e1", "c1", 100);
    s = issueBill(s, {
      shopId: "s1", billId: "b9", entryId: "e9", prefix: "KB", fy: "2027-28", kind: "credit",
      customerId: "c1", lines: [line("atta", 100)], totalPaise: 100, createdAt: "2027-05-01T10:00:00+05:30", confirmedByUser: true,
    });
    expect(s.bills[1].number).toBe("KB/2027-28/0001");
  });

  it("keeps a cancelled bill's number, so the next bill has no gap", () => {
    let s = credit(emptyLedger(), "e1", "c1", 100);
    s = credit(s, "e2", "c1", 200);
    s = cancelBill(s, { billId: "b-e2", reversalId: "e3", reason: "wrong item", createdAt: T, confirmedByUser: true });
    expect(s.bills[1]).toMatchObject({ number: "KB/2026-27/0002", status: "cancelled", cancelReason: "wrong item" });
    expect(balance(s, "c1")).toBe(100);
    s = credit(s, "e4", "c1", 300);
    expect(s.bills[2].number).toBe("KB/2026-27/0003");
    expect(checkBillNumbers(s.bills.map((b) => b.number))).toEqual([]);
  });

  it("refuses a credit bill without a customer, and a bill with a wrong total", () => {
    expect(() => issueBill(emptyLedger(), {
      shopId: "s1", billId: "b1", entryId: "e1", prefix: "KB", fy: "2026-27", kind: "credit",
      customerId: null, lines: [line("atta", 100)], totalPaise: 100, createdAt: T, confirmedByUser: true,
    })).toThrow(LedgerError);
    expect(() => issueBill(emptyLedger(), {
      shopId: "s1", billId: "b1", entryId: "e1", prefix: "KB", fy: "2026-27", kind: "cash",
      customerId: null, lines: [line("atta", 100)], totalPaise: 999, createdAt: T, confirmedByUser: true,
    })).toThrow(/I5/);
  });

  it("is all-or-nothing: a refused write leaves the earlier state unchanged", () => {
    const s = credit(emptyLedger(), "e1", "c1", 100);
    const before = JSON.stringify(s);
    expect(() => credit(s, "e1", "c1", 200)).toThrow(LedgerError); // duplicate entry id breaks I1
    expect(JSON.stringify(s)).toBe(before);
  });
});
