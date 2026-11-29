// Regression tests for the implicit state machines in the ledger (Bill lifecycle, Reversal lifecycle,
// FY bill numbering, Shop ownership binding) and invariant oracle hardening.
import { describe, expect, it } from "vitest";
import { checkBill, checkBillNumbers, checkLedger } from "./invariants";
import { appendEntry, cancelBill, emptyLedger, financialYearOf, issueBill, LedgerError, reverseEntry } from "./ledger";
import type { BillLine, StoredEntry } from "./types";

const T = "2026-11-29T10:00:00+05:30";
const line = (paise: number): BillLine => ({
  itemName: "atta",
  qty: 1,
  unit: "kg",
  qtyBase: 1000,
  perUnitBase: 1000,
  unitPricePaise: paise,
  taxRatePercent: null,
  taxablePaise: paise,
  taxPaise: 0,
  linePaise: paise,
});

describe("State machine 1 & 2: Bill and Entry Reversal lifecycles", () => {
  it("refuses direct reversal of a bill's entry via appendEntry (closes I8 bypass)", () => {
    const s = issueBill(emptyLedger(), {
      shopId: "s1", billId: "b1", entryId: "e1", prefix: "KB", fy: "2026-27",
      kind: "credit", customerId: "c1", lines: [line(12000)], totalPaise: 12000,
      createdAt: T, confirmedByUser: true,
    });
    const sneakyReversal: StoredEntry = {
      id: "e2", shopId: "s1", customerId: "c1", kind: "reversal",
      amountPaise: -12000, reversesEntryId: "e1", confirmedByUser: true,
      billId: "b1", createdAt: T, source: "text", note: null,
    };
    expect(() => appendEntry(s, sneakyReversal)).toThrow(/I8/);
  });

  it("refuses non-reversal entries carrying reversesEntryId (prevents entry poisoning)", () => {
    const p1: StoredEntry = {
      id: "p1", shopId: "s1", customerId: "c1", kind: "payment",
      amountPaise: -5000, reversesEntryId: null, confirmedByUser: true,
      billId: null, createdAt: T, source: "text", note: null,
    };
    const poison: StoredEntry = {
      id: "p2", shopId: "s1", customerId: "c1", kind: "payment",
      amountPaise: -1000, reversesEntryId: "p1", confirmedByUser: true,
      billId: null, createdAt: T, source: "text", note: null,
    };
    const s = appendEntry(emptyLedger(), p1);
    expect(() => appendEntry(s, poison)).toThrow(/I4/);
    expect(checkLedger([], [p1, poison]).join()).toMatch(/I4 non-reversal/);
  });

  it("refuses customerless credit/payment/opening_balance and orphan billId via appendEntry", () => {
    const orphan: StoredEntry = {
      id: "e1", shopId: "s1", customerId: "c1", kind: "credit_sale",
      amountPaise: 5000, reversesEntryId: null, confirmedByUser: true,
      billId: "nonexistent-bill", createdAt: T, source: "text", note: null,
    };
    expect(() => appendEntry(emptyLedger(), orphan)).toThrow(/I8/);

    const noCust: StoredEntry = {
      id: "e2", shopId: "s1", customerId: null, kind: "payment",
      amountPaise: -500, reversesEntryId: null, confirmedByUser: true,
      billId: null, createdAt: T, source: "text", note: null,
    };
    expect(() => appendEntry(emptyLedger(), noCust)).toThrow(/I2/);
  });

  it("refuses time-travel reversals and closed-FY reversals (K03 §3)", () => {
    const s = issueBill(emptyLedger(), {
      shopId: "s1", billId: "b1", entryId: "e1", prefix: "KB", fy: "2025-26",
      kind: "credit", customerId: "c1", lines: [line(10000)], totalPaise: 10000,
      createdAt: "2026-03-31T23:00:00+05:30", confirmedByUser: true,
    });
    expect(() =>
      cancelBill(s, { billId: "b1", reversalId: "e2", reason: "late", createdAt: "2026-04-01T00:01:00+05:30", confirmedByUser: true }),
    ).toThrow(/closed financial year/);
    expect(() =>
      cancelBill(s, { billId: "b1", reversalId: "e2", reason: "early", createdAt: "2026-03-30T10:00:00+05:30", confirmedByUser: true }),
    ).toThrow(/predate/);

    const p: StoredEntry = {
      id: "p1", shopId: "s1", customerId: "c1", kind: "payment",
      amountPaise: -1000, reversesEntryId: null, confirmedByUser: true,
      billId: null, createdAt: "2026-03-31T10:00:00+05:30", source: "voice", note: null,
    };
    const s2 = appendEntry(emptyLedger(), p);
    expect(() =>
      reverseEntry(s2, { reversalId: "r1", entryId: "p1", createdAt: "2026-04-05T10:00:00+05:30", confirmedByUser: true }),
    ).toThrow(/closed financial year/);
  });

  it("isolates ledger state from caller mutation of input arrays and objects (I1/I5)", () => {
    const lines = [line(10000)];
    const s = issueBill(emptyLedger(), {
      shopId: "s1", billId: "b1", entryId: "e1", prefix: "KB", fy: "2026-27",
      kind: "credit", customerId: "c1", lines, totalPaise: 10000,
      createdAt: T, confirmedByUser: true,
    });
    lines[0].linePaise = 999999;
    expect(s.bills[0].lines[0].linePaise).toBe(10000);
    expect(checkBill(s.bills[0])).toEqual([]);
  });
});

describe("State machine 3 & 4: FY Bill Numbering, Dates, Prefix, and Shop Ownership", () => {
  it("rejects invalid calendar dates in financialYearOf", () => {
    expect(() => financialYearOf("2026-00-00")).toThrow(LedgerError);
    expect(() => financialYearOf("2026-99-99")).toThrow(LedgerError);
    expect(() => financialYearOf("2026-02-31")).toThrow(LedgerError);
    expect(() => financialYearOf("2026-04-01garbage")).toThrow(LedgerError);
  });

  it("rejects invalid prefixes, mid-FY prefix changes, empty bills, and qty/unit mismatches", () => {
    expect(() =>
      issueBill(emptyLedger(), {
        shopId: "s1", billId: "b1", entryId: "e1", prefix: "bad-prefix", fy: "2026-27",
        kind: "cash", customerId: null, lines: [line(100)], totalPaise: 100,
        createdAt: T, confirmedByUser: true,
      }),
    ).toThrow(/prefix/);

    expect(() =>
      issueBill(emptyLedger(), {
        shopId: "s1", billId: "b1", entryId: "e1", prefix: "KB", fy: "2026-27",
        kind: "cash", customerId: null, lines: [], totalPaise: 0,
        createdAt: T, confirmedByUser: true,
      }),
    ).toThrow(/at least one line/);

    const s = issueBill(emptyLedger(), {
      shopId: "s1", billId: "b1", entryId: "e1", prefix: "KB", fy: "2026-27",
      kind: "cash", customerId: null, lines: [line(100)], totalPaise: 100,
      createdAt: T, confirmedByUser: true,
    });
    expect(() =>
      issueBill(s, {
        shopId: "s1", billId: "b2", entryId: "e2", prefix: "XX", fy: "2026-27",
        kind: "cash", customerId: null, lines: [line(100)], totalPaise: 100,
        createdAt: T, confirmedByUser: true,
      }),
    ).toThrow(/changes prefix/);

    const badQty: BillLine = { ...line(6000), qty: 500 };
    expect(() =>
      issueBill(emptyLedger(), {
        shopId: "s1", billId: "b1", entryId: "e1", prefix: "KB", fy: "2026-27",
        kind: "cash", customerId: null, lines: [badQty], totalPaise: 6000,
        createdAt: T, confirmedByUser: true,
      }),
    ).toThrow(/qtyBase/);
  });

  it("rejects empty shopId", () => {
    expect(() =>
      issueBill(emptyLedger(), {
        shopId: "   ", billId: "b1", entryId: "e1", prefix: "KB", fy: "2026-27",
        kind: "cash", customerId: null, lines: [line(100)], totalPaise: 100,
        createdAt: T, confirmedByUser: true,
      }),
    ).toThrow(/I9/);
  });

  it("hardened oracle checks catch negative/float bills, invalid FYs, and mixed prefixes", () => {
    expect(checkBill({ totalPaise: -100, lines: [{ taxablePaise: -100, taxPaise: 0, linePaise: -100 }] }).length).toBeGreaterThan(0);
    expect(checkBill({ totalPaise: 10.5, lines: [{ taxablePaise: 10.5, taxPaise: 0, linePaise: 10.5 }] }).length).toBeGreaterThan(0);
    expect(checkBill({ totalPaise: 0, lines: [] }).length).toBeGreaterThan(0);
    expect(checkBillNumbers(["KB/2026-99/0001"]).join()).toMatch(/wrong format/);
    expect(checkBillNumbers(["KB/2026-27/00001"]).join()).toMatch(/wrong format/);
    expect(checkBillNumbers(["KB/2026-27/0001", "AB/2026-27/0002"]).join()).toMatch(/changes prefix/);
  });
});
