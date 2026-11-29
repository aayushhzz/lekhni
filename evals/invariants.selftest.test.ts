// Harness self-test (K13 §8): each invariant I1–I9 must fail on a deliberately broken ledger.
import { describe, expect, it } from "vitest";
import { balanceOf, checkBill, checkBillNumbers, checkBills, checkLedger, checkSingleShop, type LedgerEntry } from "../src/ledger/invariants";

const sale = (id: string, over: Partial<LedgerEntry> = {}): LedgerEntry => ({
  id,
  customerId: "c1",
  kind: "credit_sale",
  amountPaise: 12000,
  reversesEntryId: null,
  confirmedByUser: true,
  ...over,
});

/** I3: the engine's reported balances must equal balances derived from the entries. */
function checkReported(entries: LedgerEntry[], reported: Record<string, number>): string[] {
  return Object.entries(reported)
    .filter(([cid, paise]) => balanceOf(entries, cid) !== paise)
    .map(([cid]) => `I3 reported balance for ${cid} does not match its entries`);
}

describe("each invariant can fail (K13 §2, §8)", () => {
  it("I1 append-only: a changed entry fails", () => {
    const prev = [sale("e1")];
    expect(checkLedger(prev, [sale("e1", { amountPaise: 1 })]).join()).toMatch(/I1/);
  });

  it("I2 integers and sign: a fractional amount, a negative sale, a positive payment each fail", () => {
    expect(checkLedger([], [sale("e1", { amountPaise: 1.5 })]).join()).toMatch(/I2/);
    expect(checkLedger([], [sale("e1", { amountPaise: -100 })]).join()).toMatch(/I2/);
    expect(checkLedger([], [sale("e1"), sale("e2", { kind: "payment", amountPaise: 100 })]).join()).toMatch(/I2/);
  });

  it("I3 derived balance: a reported balance that drifts from the entries fails", () => {
    const entries = [sale("e1"), sale("e2", { kind: "payment", amountPaise: -5000 })];
    expect(checkReported(entries, { c1: 7000 })).toEqual([]);
    expect(checkReported(entries, { c1: 12000 }).join()).toMatch(/I3/);
  });

  it("I4 reversal: a reversal of a missing entry, a wrong amount, or a second reversal each fail", () => {
    expect(checkLedger([], [sale("e1"), sale("e2", { kind: "reversal", amountPaise: -12000, reversesEntryId: "nope" })]).join()).toMatch(/I4/);
    expect(checkLedger([], [sale("e1"), sale("e2", { kind: "reversal", amountPaise: -100, reversesEntryId: "e1" })]).join()).toMatch(/I4/);
    expect(
      checkLedger(
        [],
        [
          sale("e1"),
          sale("e2", { kind: "reversal", amountPaise: -12000, reversesEntryId: "e1" }),
          sale("e3", { kind: "reversal", amountPaise: -12000, reversesEntryId: "e1" }),
        ],
      ).join(),
    ).toMatch(/I4/);
  });

  it("I5 bill totals: a line whose total is not taxable plus tax fails", () => {
    expect(checkBill({ totalPaise: 100, lines: [{ taxablePaise: 50, taxPaise: 10, linePaise: 60 }] }).join()).toMatch(/I5/);
  });

  it("I6 confirmed money: an unconfirmed money entry fails", () => {
    expect(checkLedger([], [sale("e1", { confirmedByUser: false })]).join()).toMatch(/I6/);
  });

  it("I7 bill numbers: a duplicate or a gap in the sequence fails", () => {
    expect(checkBillNumbers(["KB/2026-27/0001", "KB/2026-27/0001"]).join()).toMatch(/I7/);
    expect(checkBillNumbers(["KB/2026-27/0001", "KB/2026-27/0003"]).join()).toMatch(/I7/);
  });

  it("I8 bill state: a cancelled bill whose entry is still live fails", () => {
    expect(checkBills([{ id: "b1", entryId: "e1", status: "cancelled" }], [sale("e1")]).join()).toMatch(/I8/);
  });

  it("I9 one shop: a ledger that holds two shops fails", () => {
    expect(checkSingleShop(["s1", "s2"]).join()).toMatch(/I9/);
    expect(checkSingleShop(["s1", "s1"])).toEqual([]);
  });

  it("a clean ledger passes every check", () => {
    const entries = [sale("e1"), sale("e2", { kind: "payment", amountPaise: -5000 })];
    expect(checkLedger([], entries)).toEqual([]);
    expect(checkReported(entries, { c1: 7000 })).toEqual([]);
  });
});
