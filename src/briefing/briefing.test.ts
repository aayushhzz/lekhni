// K19 §7. Morning briefing: pure function over the ledger. Every check below uses a fixed `now`.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { appendEntry, balance, emptyLedger, reverseEntry } from "../ledger/ledger";
import type { Bill, LedgerState, StoredEntry } from "../ledger/types";
import type { Customer, Item, Lang } from "../engine/types";
import { REPLIES } from "../engine/replies";
import { BRIEFING_CONFIG } from "./config";
import { buildBriefing, guardRephrase, renderBriefing } from "./briefing";

const IST = "+05:30";
const NOW = `2026-12-13T10:00:00${IST}`; // today IST = 2026-12-13, yesterday = 2026-12-12
const CUSTOMERS: Customer[] = [
  { id: "c1", name: "Sharma ji", phoneLast4: null, lastVisit: null },
  { id: "c2", name: "Ramesh", phoneLast4: null, lastVisit: null },
  { id: "c3", name: "Gita", phoneLast4: null, lastVisit: null },
];
const ITEMS: Item[] = [{ name: "atta", aliases: [], unit: "kg", taxRatePercent: 5, defaultPaise: null }];

let n = 0;
function entry(p: Partial<StoredEntry> & Pick<StoredEntry, "kind" | "amountPaise" | "createdAt">): StoredEntry {
  n += 1;
  return {
    id: `e${n}`, shopId: "s1", customerId: null, reversesEntryId: null, confirmedByUser: true,
    billId: null, source: "text", note: null, ...p,
  };
}
function withEntries(entries: StoredEntry[], bills: Bill[] = []): LedgerState {
  return entries.reduce<LedgerState>((s, e) => appendEntry(s, e), { entries: [], bills });
}
const build = (state: LedgerState, now = NOW, extra = {}) => buildBriefing(state, CUSTOMERS, ITEMS, now, "Asia/Kolkata", BRIEFING_CONFIG, extra);

describe("K19 §2 day boundaries", () => {
  it("B1: 'yesterday' is the IST calendar day, so a UTC now still on the previous UTC day counts as IST today", () => {
    // 2026-12-13T00:30 IST is 2026-12-12T19:00Z. Yesterday in IST is 2026-12-12, not the UTC day before.
    const now = "2026-12-12T19:00:00Z";
    const state = withEntries([
      entry({ kind: "cash_sale", amountPaise: 1000, createdAt: "2026-12-12T23:50:00+05:30" }), // IST Dec 12
      entry({ kind: "cash_sale", amountPaise: 9900, createdAt: "2026-12-12T18:50:00Z" }),      // IST Dec 13 00:20
    ]);
    const b = build(state, now);
    expect(b.date).toBe("2026-12-12");
    expect(b.cashPaise).toBe(1000);
  });

  it("B2: an entry belongs to the IST day of its createdAt", () => {
    const state = withEntries([entry({ kind: "credit_sale", amountPaise: 500, customerId: "c1", createdAt: "2026-12-12T00:10:00+05:30" })]);
    expect(build(state).creditPaise).toBe(500);
  });

  it("B3: a reversal counts on the day it was written and does not rewrite the original day", () => {
    const sale = entry({ kind: "cash_sale", amountPaise: 1000, createdAt: "2026-12-11T10:00:00+05:30" });
    const state = reverseEntry(withEntries([sale]), {
      reversalId: "r1", entryId: sale.id, createdAt: "2026-12-12T10:00:00+05:30", confirmedByUser: true,
    });
    const yesterday = build(state, "2026-12-13T10:00:00+05:30");
    expect(yesterday.date).toBe("2026-12-12");
    expect(yesterday.cashPaise).toBe(-1000);
    expect(yesterday.salesPaise).toBe(-1000);
    const dayBefore = build(state, "2026-12-12T10:00:00+05:30");
    expect(dayBefore.date).toBe("2026-12-11");
    expect(dayBefore.cashPaise).toBe(1000);
  });

  it("B4: salesPaise = cashPaise + creditPaise, and payments are not sales", () => {
    const state = withEntries([
      entry({ kind: "cash_sale", amountPaise: 700, createdAt: "2026-12-12T11:00:00+05:30" }),
      entry({ kind: "credit_sale", amountPaise: 300, customerId: "c1", createdAt: "2026-12-12T12:00:00+05:30" }),
      entry({ kind: "payment", amountPaise: -200, customerId: "c1", createdAt: "2026-12-12T13:00:00+05:30" }),
    ]);
    const b = build(state);
    expect(b.salesPaise).toBe(b.cashPaise + b.creditPaise);
    expect(b.salesPaise).toBe(1000);
    expect(b.paymentsPaise).toBe(200);
    expect(b.cashCollectedPaise).toBe(900);
  });

  it("B5: cancelled bills keep their entry as written; the briefing does not edit history", () => {
    const bill: Bill = {
      id: "b1", shopId: "s1", fy: "2026-27", number: "KB/2026-27/0001", customerId: null, lines: [],
      totalPaise: 800, entryId: "e1", status: "cancelled", cancelReason: "typo", createdAt: "2026-12-12T10:00:00+05:30",
    };
    const state = withEntries([entry({ id: "e1", kind: "cash_sale", amountPaise: 800, billId: "b1", createdAt: "2026-12-12T10:00:00+05:30" })], [bill]);
    const b = build(state);
    expect(b.cashPaise).toBe(800);
    expect(b.billCount).toBe(1);
  });

  it("B6: totalOutstandingPaise is the sum of balance() over customers with a positive balance (random ledgers)", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const rand = rng(seed);
      let state = emptyLedger();
      for (let i = 0; i < 40; i++) {
        const c = CUSTOMERS[Math.floor(rand() * CUSTOMERS.length)].id;
        const day = 1 + Math.floor(rand() * 12);
        const createdAt = `2026-12-${String(day).padStart(2, "0")}T10:00:00${IST}`;
        const r = rand();
        if (r < 0.45) state = appendEntry(state, entry({ kind: "credit_sale", amountPaise: 100 + Math.floor(rand() * 9000), customerId: c, createdAt }));
        else if (r < 0.8) state = appendEntry(state, entry({ kind: "payment", amountPaise: -(100 + Math.floor(rand() * 9000)), customerId: c, createdAt }));
        else if (r < 0.9) state = appendEntry(state, entry({ kind: "cash_sale", amountPaise: 100 + Math.floor(rand() * 900), createdAt }));
        else state = appendEntry(state, entry({ kind: "opening_balance", amountPaise: -(100 + Math.floor(rand() * 900)), customerId: c, createdAt }));
      }
      const b = build(state, `2026-12-13T10:00:00${IST}`);
      const expected = CUSTOMERS.reduce((s, c) => s + Math.max(0, balance(state, c.id)), 0);
      expect(b.totalOutstandingPaise, `seed ${seed}`).toBe(expected);
      expect(b.salesPaise, `seed ${seed}`).toBe(b.cashPaise + b.creditPaise);
    }
  });
});

describe("K19 §1 shape and empty day", () => {
  it("an empty day shows zeros, no bill numbers, and no flags", () => {
    const b = build(emptyLedger());
    expect(b).toMatchObject({ date: "2026-12-12", salesPaise: 0, cashPaise: 0, creditPaise: 0, paymentsPaise: 0, billCount: 0, firstBillNumber: null, lastBillNumber: null, totalOutstandingPaise: 0, attention: [] });
  });

  it("one customer with a negative balance is an advance, not a debt", () => {
    const state = withEntries([entry({ kind: "opening_balance", amountPaise: -500, customerId: "c2", createdAt: "2026-11-01T10:00:00+05:30" })]);
    const b = build(state);
    expect(b.advanceHeld).toEqual([{ customerId: "c2", balancePaise: -500 }]);
    expect(b.topOwed).toEqual([]);
    expect(b.totalOutstandingPaise).toBe(0);
  });

  it("topOwed is largest first, ties by customerId, up to 5", () => {
    const state = withEntries([
      entry({ kind: "credit_sale", amountPaise: 300, customerId: "c3", createdAt: "2026-12-01T10:00:00+05:30" }),
      entry({ kind: "credit_sale", amountPaise: 900, customerId: "c2", createdAt: "2026-12-01T10:00:00+05:30" }),
      entry({ kind: "credit_sale", amountPaise: 900, customerId: "c1", createdAt: "2026-12-01T10:00:00+05:30" }),
    ]);
    expect(build(state).topOwed.map((x) => x.customerId)).toEqual(["c1", "c2", "c3"]);
  });
});

describe("K19 §3 overdue", () => {
  const credit = (createdAt: string, customerId = "c1") => entry({ kind: "credit_sale", amountPaise: 1000, customerId, createdAt });

  it("boundary: exactly overdueAfterDays since the first credit sale is overdue", () => {
    // NOW is 2026-12-13. 30 days before is 2026-11-13.
    const b = build(withEntries([credit("2026-11-13T10:00:00+05:30")]));
    expect(b.overdue).toEqual([{ customerId: "c1", balancePaise: 1000, daysSincePayment: 30 }]);
  });

  it("one day less is not overdue", () => {
    expect(build(withEntries([credit("2026-11-14T10:00:00+05:30")])).overdue).toEqual([]);
  });

  it("a payment resets the clock: a balance still due after a recent payment is not overdue", () => {
    const state = withEntries([
      credit("2026-10-01T10:00:00+05:30"),
      entry({ kind: "payment", amountPaise: -400, customerId: "c1", createdAt: "2026-12-10T10:00:00+05:30" }),
    ]);
    expect(build(state).overdue).toEqual([]);
  });

  it("a zero or negative balance is never overdue, even when old", () => {
    const state = withEntries([
      credit("2026-10-01T10:00:00+05:30", "c2"),
      entry({ kind: "payment", amountPaise: -1500, customerId: "c2", createdAt: "2026-10-02T10:00:00+05:30" }),
    ]);
    expect(build(state).overdue).toEqual([]);
  });
});

describe("K19 §4 attention flags and §2a health", () => {
  it("a flag is generated only when its count is above zero", () => {
    expect(build(emptyLedger()).attention).toEqual([]);
    const b = build(emptyLedger(), NOW, { droppedPendingYesterday: 2, outboxStale: 1 });
    expect(b.attention).toEqual([
      { code: "unconfirmed_pending", count: 2 },
      { code: "sync_backlog", count: 1 },
    ]);
  });

  it("tax_not_set counts lines sold yesterday with no tax rate, never a guessed rate", () => {
    const line = (itemName: string, taxRatePercent: number | null) => ({
      itemName, qty: 1, unit: "pc", qtyBase: 1, perUnitBase: 1, unitPricePaise: 100, taxRatePercent,
      taxablePaise: 100, taxPaise: 0, linePaise: 100,
    });
    const bill: Bill = {
      id: "b1", shopId: "s1", fy: "2026-27", number: "KB/2026-27/0001", customerId: null,
      lines: [line("atta", 5), line("soap", null), line("dal", null)], totalPaise: 300, entryId: "e1",
      status: "issued", cancelReason: null, createdAt: "2026-12-12T10:00:00+05:30",
    };
    const state = withEntries([entry({ id: "e1", kind: "cash_sale", amountPaise: 300, billId: "b1", createdAt: "2026-12-12T10:00:00+05:30" })], [bill]);
    const flag = build(state).attention.find((f) => f.code === "tax_not_set");
    expect(flag).toEqual({ code: "tax_not_set", count: 2 });
  });

  it("bill_gap flags missing numbers in the financial year", () => {
    const mk = (num: string, id: string): Bill => ({
      id, shopId: "s1", fy: "2026-27", number: num, customerId: null, lines: [], totalPaise: 0, entryId: `e-${id}`,
      status: "cancelled", cancelReason: "x", createdAt: "2026-12-01T10:00:00+05:30",
    });
    const b = build(withEntries([], [mk("KB/2026-27/0001", "a"), mk("KB/2026-27/0003", "b")]));
    expect(b.attention).toContainEqual({ code: "bill_gap", count: 1 });
  });

  it("every health signal carries integer numbers behind it", () => {
    const state = withEntries([
      entry({ kind: "credit_sale", amountPaise: 1000, customerId: "c1", createdAt: "2026-12-10T10:00:00+05:30" }),
      entry({ kind: "payment", amountPaise: -400, customerId: "c1", createdAt: "2026-12-11T10:00:00+05:30" }),
    ]);
    const b = build(state);
    expect(b.health.map((s) => s.code)).toEqual(["collections", "dues_age", "concentration"]);
    for (const s of b.health) {
      expect(Number.isSafeInteger(s.valuePaise), s.code).toBe(true);
      expect(Number.isSafeInteger(s.basisPaise), s.code).toBe(true);
      expect(["ok", "watch", "act"]).toContain(s.status);
    }
  });
});

describe("K19 §5 replies", () => {
  const LANGS: Lang[] = ["en", "hinglish", "hi"];
  const FORBIDDEN = /\b(submitted|filed|approved|guaranteed)\b/i;

  it("every briefing key exists in all three languages and none uses a forbidden word", () => {
    const keys = Object.keys(REPLIES.en).filter((k) => k.startsWith("briefing_"));
    expect(keys.length).toBeGreaterThan(0);
    for (const lang of LANGS) {
      for (const k of keys) {
        const text = REPLIES[lang][k as keyof typeof REPLIES.en];
        expect(typeof text, `${lang}.${k}`).toBe("string");
        expect(FORBIDDEN.test(text), `${lang}.${k}`).toBe(false);
      }
    }
  });

  it("renders at most 6 lines in every language, for a busy day", () => {
    const state = withEntries([
      entry({ kind: "cash_sale", amountPaise: 5000, createdAt: "2026-12-12T10:00:00+05:30" }),
      entry({ kind: "credit_sale", amountPaise: 1000, customerId: "c1", createdAt: "2026-11-01T10:00:00+05:30" }),
      entry({ kind: "payment", amountPaise: -200, customerId: "c2", createdAt: "2026-12-12T10:00:00+05:30" }),
    ]);
    const b = build(state, NOW, { droppedPendingYesterday: 1, outboxStale: 1 });
    for (const lang of LANGS) {
      const lines = renderBriefing(b, CUSTOMERS, lang);
      expect(lines.length).toBeLessThanOrEqual(6);
      expect(lines.length).toBeGreaterThan(0);
    }
  });

  it("an empty day says there was no entry, and still shows outstanding", () => {
    const lines = renderBriefing(build(emptyLedger()), CUSTOMERS, "hinglish");
    expect(lines[0]).toBe(REPLIES.hinglish.briefing_no_activity);
    expect(lines.join("\n")).toContain(REPLIES.hinglish.briefing_outstanding.split("{total}")[0].trim());
  });
});

describe("K19 §5 rephrase guard", () => {
  const det = "Kal ki bikri: ₹1,200 (2 bill).\nKul baaki: ₹5,000.";

  it("a rephrase that keeps every number is accepted", () => {
    const cand = "Kal ₹1,200 ki bikri hui, 2 bill. Kul baaki ₹5,000 hai.";
    expect(guardRephrase(det, cand)).toBe(cand);
  });

  it("a rephrase that changes a number is rejected and the deterministic text is used", () => {
    expect(guardRephrase(det, "Kal ki bikri ₹1,300 (2 bill). Kul baaki ₹5,000.")).toBe(det);
  });

  it("no model output, or an empty one, falls back to the deterministic text", () => {
    expect(guardRephrase(det, null)).toBe(det);
    expect(guardRephrase(det, "   ")).toBe(det);
  });
});

describe("K19 §7 determinism", () => {
  it("two calls with the same input are deep-equal", () => {
    const state = withEntries([entry({ kind: "credit_sale", amountPaise: 1000, customerId: "c1", createdAt: "2026-11-01T10:00:00+05:30" })]);
    expect(build(state)).toEqual(build(state));
  });

  it("the module contains no Date.now and no fetch", () => {
    const src = readFileSync(new URL("./briefing.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/Date\.now/);
    expect(src).not.toMatch(/\bfetch\s*\(/);
  });
});

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 0x100000000;
  };
}
