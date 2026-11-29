// Review fixes: cash-bill balances, tax recomputation on issue, financial-year rules, bill numbers past 9999, speed.
import { describe, expect, it } from "vitest";
import { checkBillNumbers, checkLedger } from "./invariants";
import { balance, cancelBill, emptyLedger, financialYearOf, issueBill } from "./ledger";
import type { BillLine } from "./types";

const T = "2026-11-29T10:00:00+05:30";
const line = (paise: number, taxRatePercent: number | null = null): BillLine => ({
  itemName: "cheeni", qty: 1, unit: "kg", qtyBase: 1000, perUnitBase: 1000, unitPricePaise: paise,
  taxRatePercent, taxablePaise: paise, taxPaise: 0, linePaise: paise,
});
const cash = (s: ReturnType<typeof emptyLedger>, id: string, customerId: string | null, paise: number) =>
  issueBill(s, { shopId: "s1", billId: `b-${id}`, entryId: id, prefix: "KB", fy: "2026-27", kind: "cash", customerId, lines: [line(paise)], totalPaise: paise, createdAt: T, confirmedByUser: true });

describe("cash sales never move a balance, even when reversed (K03 §2)", () => {
  it("cancelling a named cash bill leaves the customer's balance at zero", () => {
    let s = cash(emptyLedger(), "e1", "c1", 15000);
    expect(balance(s, "c1")).toBe(0);
    s = cancelBill(s, { billId: "b-e1", reversalId: "e2", reason: "wrong", createdAt: T, confirmedByUser: true });
    expect(balance(s, "c1")).toBe(0);
    expect(checkLedger([], s.entries)).toEqual([]);
  });
});

describe("bill lines are recomputed with the tax rules on issue (K02 §5)", () => {
  it("refuses a line whose tax does not match its rate", () => {
    const bad: BillLine = { ...line(10000, 18), taxPaise: 0, linePaise: 10000 };
    expect(() => issueBill(emptyLedger(), {
      shopId: "s1", billId: "b1", entryId: "e1", prefix: "KB", fy: "2026-27", kind: "cash", customerId: null,
      lines: [bad], totalPaise: 10000, createdAt: T, confirmedByUser: true,
    })).toThrow(/tax rules/);
  });
  it("accepts a line whose tax is right", () => {
    const good: BillLine = { ...line(10000, 18), taxPaise: 1800, linePaise: 11800 };
    const s = issueBill(emptyLedger(), {
      shopId: "s1", billId: "b1", entryId: "e1", prefix: "KB", fy: "2026-27", kind: "cash", customerId: null,
      lines: [good], totalPaise: 11800, createdAt: T, confirmedByUser: true,
    });
    expect(s.bills[0].totalPaise).toBe(11800);
  });
});

describe("financial year (K02 §6)", () => {
  it("April starts a new year; March belongs to the year before", () => {
    expect(financialYearOf("2026-04-01T00:00:00+05:30")).toBe("2026-27");
    expect(financialYearOf("2026-03-31T23:59:00+05:30")).toBe("2025-26");
  });
  it("refuses a bill whose year does not match its date, including back-dating", () => {
    expect(() => issueBill(emptyLedger(), {
      shopId: "s1", billId: "b1", entryId: "e1", prefix: "KB", fy: "2026-28", kind: "cash", customerId: null,
      lines: [line(100)], totalPaise: 100, createdAt: T, confirmedByUser: true,
    })).toThrow(/does not match/);
    expect(() => issueBill(emptyLedger(), {
      shopId: "s1", billId: "b1", entryId: "e1", prefix: "KB", fy: "2026-27", kind: "cash", customerId: null,
      lines: [line(100)], totalPaise: 100, createdAt: "2026-02-10T10:00:00+05:30", confirmedByUser: true,
    })).toThrow(/does not match/);
  });
});

describe("bill numbers past 9999 (I7)", () => {
  it("accepts a five-digit number in sequence", () => {
    expect(checkBillNumbers(["KB/2026-27/0001", "KB/2026-27/10000"]).join()).toMatch(/gap/);
    expect(checkBillNumbers(Array.from({ length: 10000 }, (_, i) => `KB/2026-27/${String(i + 1).padStart(4, "0")}`))).toEqual([]);
  });
});

describe("speed: a shop's full year of bills stays fast (K09 scale)", () => {
  it("issues 10,000 bills in well under a minute", () => {
    let s = emptyLedger();
    const start = Date.now();
    for (let i = 0; i < 10000; i++) {
      s = issueBill(s, {
        shopId: "s1", billId: `b${i}`, entryId: `e${i}`, prefix: "KB", fy: "2026-27", kind: "credit", customerId: `c${i % 50}`,
        lines: [line(12000)], totalPaise: 12000, createdAt: T, confirmedByUser: true,
      });
    }
    const ms = Date.now() - start;
    console.log(`10,000 bills issued in ${ms} ms`);
    expect(s.bills.at(-1)?.number).toBe("KB/2026-27/10000");
    expect(ms).toBeLessThan(60000);
  }, 120000);
});
