import { describe, expect, it } from "vitest";
import { balanceOf, checkBill, checkBillNumbers, checkLedger, type LedgerEntry } from "./invariants";

const sale: LedgerEntry = { id: "e1", customerId: "c1", kind: "credit_sale", amountPaise: 12000, reversesEntryId: null, confirmedByUser: true };
const pay: LedgerEntry = { id: "e2", customerId: "c1", kind: "payment", amountPaise: -5000, reversesEntryId: null, confirmedByUser: true };
const undoPay: LedgerEntry = { id: "e3", customerId: "c1", kind: "reversal", amountPaise: 5000, reversesEntryId: "e2", confirmedByUser: true };

describe("balanceOf (derived, K03 §2)", () => {
  it("sums sales, payments and reversals; ignores cash sales", () => {
    const cash: LedgerEntry = { id: "e4", customerId: "c1", kind: "cash_sale", amountPaise: 9999, reversesEntryId: null, confirmedByUser: true };
    expect(balanceOf([sale, pay, undoPay, cash], "c1")).toBe(12000);
  });
  it("a payment then its reversal restores the balance", () => {
    expect(balanceOf([sale, pay, undoPay], "c1")).toBe(12000);
    expect(balanceOf([sale, pay], "c1")).toBe(7000);
  });
});

describe("checkLedger", () => {
  it("accepts a clean append", () => {
    expect(checkLedger([sale], [sale, pay, undoPay])).toEqual([]);
  });
  it("I1 flags removed or changed history", () => {
    expect(checkLedger([sale, pay], [sale])).toEqual(expect.arrayContaining([expect.stringMatching(/^I1 entries removed/)]));
    expect(checkLedger([sale], [{ ...sale, amountPaise: 1 }]).join()).toMatch(/I1 entry e1 changed/);
  });
  it("I2 flags float amounts and wrong signs", () => {
    expect(checkLedger([], [{ ...sale, amountPaise: 120.5 }]).join()).toMatch(/I2 .*not an integer/);
    expect(checkLedger([], [{ ...sale, amountPaise: -1 }]).join()).toMatch(/I2 credit_sale/);
    expect(checkLedger([], [{ ...pay, amountPaise: 100 }]).join()).toMatch(/I2 payment/);
  });
  it("I4 flags a reversal that doesn't negate, points nowhere, or is reversed twice", () => {
    expect(checkLedger([sale, pay], [sale, pay, { ...undoPay, amountPaise: 4000 }]).join()).toMatch(/does not negate/);
    expect(checkLedger([sale], [sale, { ...undoPay, reversesEntryId: "nope" }]).join()).toMatch(/missing entry/);
    expect(checkLedger([sale, pay], [sale, pay, undoPay, { ...undoPay, id: "e9" }]).join()).toMatch(/reversed 2 times/);
  });
  it("I6 flags a money entry the user never confirmed", () => {
    expect(checkLedger([], [{ ...sale, confirmedByUser: false }]).join()).toMatch(/I6/);
  });
});

describe("checkBill (I5)", () => {
  it("accepts totals that add up", () => {
    expect(checkBill({ totalPaise: 12360, lines: [{ taxablePaise: 12000, taxPaise: 360, linePaise: 12360 }] })).toEqual([]);
  });
  it("flags a line that is not taxable + tax, and a total that is not the line sum", () => {
    expect(checkBill({ totalPaise: 12360, lines: [{ taxablePaise: 12000, taxPaise: 300, linePaise: 12360 }] }).join()).toMatch(/I5 line 1/);
    expect(checkBill({ totalPaise: 12000, lines: [{ taxablePaise: 12000, taxPaise: 360, linePaise: 12360 }] }).join()).toMatch(/I5 bill total/);
  });
});

describe("checkBillNumbers (I7)", () => {
  it("accepts a gapless sequence per financial year", () => {
    expect(checkBillNumbers(["KB/2026-27/0001", "KB/2026-27/0002", "KB/2027-28/0001"])).toEqual([]);
  });
  it("flags a gap, a duplicate and a bad format", () => {
    expect(checkBillNumbers(["KB/2026-27/0001", "KB/2026-27/0003"]).join()).toMatch(/gap in 2026-27/);
    expect(checkBillNumbers(["KB/2026-27/0001", "KB/2026-27/0001"]).join()).toMatch(/used twice/);
    expect(checkBillNumbers(["KB-1"]).join()).toMatch(/wrong format/);
  });
});
