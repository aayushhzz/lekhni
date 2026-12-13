// K21 §3 auto-close of paid_claimed, and K21 §7 weekly reporting line. Pure functions; time comes in as `now`.
import { describe, expect, it } from "vitest";
import { appendEntry, emptyLedger } from "../ledger/ledger";
import type { LedgerState, StoredEntry } from "../ledger/types";
import { formatINR } from "../domain/money";
import { closePaidClaims, PAYMENT_RECORDED_CLOSE } from "./autoClose";
import { weeklyLine, weeklyReport } from "./report";
import { next, project, type CollectionsState } from "./state";

const NOW = "2026-12-13T10:00:00+05:30";
const DAY = 86_400_000;
const ago = (k: number) => new Date(Date.parse(NOW) - k * DAY).toISOString();
const EMPTY: CollectionsState = { events: [] };
let n = 0;
function entry(p: Partial<StoredEntry> & Pick<StoredEntry, "kind" | "amountPaise" | "createdAt" | "customerId">): StoredEntry {
  n += 1;
  return { id: `r${n}`, shopId: "s1", reversesEntryId: null, confirmedByUser: true, billId: null, source: "text", note: null, ...p };
}
const ledgerOf = (entries: StoredEntry[]): LedgerState => entries.reduce((s, e) => appendEntry(s, e), emptyLedger());
const CREDIT = (id: string, paise = 60000, at = ago(80)) => entry({ kind: "credit_sale", amountPaise: paise, createdAt: at, customerId: id });

/** A reminder queued at `queuedAt`, shared at `sharedAt`, with the given follow-up event (or none). */
function reminder(s: CollectionsState, id: string, customerId: string, sharedAt: string, follow?: "paid_claim"): CollectionsState {
  let x = next(s, { type: "queue", reminderId: id, customerId, level: 1 }, ago(20));
  x = next(x, { type: "approve", reminderId: id }, ago(20));
  x = next(x, { type: "share", reminderId: id }, sharedAt);
  if (follow === "paid_claim") x = next(x, { type: "paid_claim", reminderId: id, reason: "said they paid" }, sharedAt);
  return x;
}

describe("K21 §3 paid_claimed closes on a payment recorded after the reminder", () => {
  it("a payment after the share closes the reminder with a reason, and the ledger is unchanged", () => {
    const l = ledgerOf([CREDIT("c1"), entry({ kind: "payment", amountPaise: -20000, createdAt: ago(1), customerId: "c1" })]);
    const before = JSON.stringify(l);
    const s = reminder(EMPTY, "rem-1", "c1", ago(3), "paid_claim");
    const out = closePaidClaims(s, l, NOW);
    const r = project(out).find((x) => x.id === "rem-1");
    expect(r?.status).toBe("closed");
    expect(r?.closeReason).toBe(PAYMENT_RECORDED_CLOSE);
    expect(JSON.stringify(l)).toBe(before);
  });

  it("a payment before the share does not count", () => {
    const l = ledgerOf([CREDIT("c1"), entry({ kind: "payment", amountPaise: -20000, createdAt: ago(5), customerId: "c1" })]);
    const s = reminder(EMPTY, "rem-1", "c1", ago(3), "paid_claim");
    expect(project(closePaidClaims(s, l, NOW))[0].status).toBe("paid_claimed");
  });

  it("a payment that was reversed does not count", () => {
    const pay = entry({ kind: "payment", amountPaise: -20000, createdAt: ago(1), customerId: "c1" });
    const rev = entry({ kind: "reversal", amountPaise: 20000, createdAt: ago(0.5), customerId: "c1", reversesEntryId: pay.id });
    const l = ledgerOf([CREDIT("c1"), pay, rev]);
    const s = reminder(EMPTY, "rem-1", "c1", ago(3), "paid_claim");
    expect(project(closePaidClaims(s, l, NOW))[0].status).toBe("paid_claimed");
  });

  it("another customer's payment does not count, and nothing is closed without a claim", () => {
    const l = ledgerOf([CREDIT("c1"), CREDIT("c2"), entry({ kind: "payment", amountPaise: -20000, createdAt: ago(1), customerId: "c2" })]);
    const s = reminder(EMPTY, "rem-1", "c1", ago(3), "paid_claim");
    expect(project(closePaidClaims(s, l, NOW))[0].status).toBe("paid_claimed");
    const shared = reminder(EMPTY, "rem-1", "c1", ago(3));
    expect(closePaidClaims(shared, l, NOW)).toBe(shared);
  });

  it("running it again after closing changes nothing", () => {
    const l = ledgerOf([CREDIT("c1"), entry({ kind: "payment", amountPaise: -20000, createdAt: ago(1), customerId: "c1" })]);
    const once = closePaidClaims(reminder(EMPTY, "rem-1", "c1", ago(3), "paid_claim"), l, NOW);
    expect(closePaidClaims(once, l, NOW)).toBe(once);
  });
});

describe("K21 §7 weekly line: counts only, no claim of cause", () => {
  it("counts reminders shared in the last 7 days and payments within 7 days after a share to the same customer", () => {
    const pay = entry({ kind: "payment", amountPaise: -42000, createdAt: ago(1), customerId: "c1" });
    const l = ledgerOf([CREDIT("c1"), CREDIT("c2"), pay, entry({ kind: "payment", amountPaise: -9000, createdAt: ago(1), customerId: "c3" })]);
    let s = reminder(EMPTY, "rem-1", "c1", ago(3));          // shared 3 days ago: counted
    s = reminder(s, "rem-2", "c2", ago(10));                  // shared 10 days ago: not counted
    const r = weeklyReport(s, l, NOW);
    expect(r.shared).toBe(1);
    expect(r.paidPaise).toBe(42000);                          // c3 had no reminder: not counted
    expect(r.paymentCount).toBe(1);
  });

  it("a payment more than 7 days after the share, or older than 7 days, is not counted", () => {
    const late = entry({ kind: "payment", amountPaise: -5000, createdAt: ago(1), customerId: "c1" });
    const old = entry({ kind: "payment", amountPaise: -7000, createdAt: ago(9), customerId: "c1" });
    const l = ledgerOf([CREDIT("c1"), late, old]);
    const s = reminder(EMPTY, "rem-1", "c1", ago(12));        // paid 11 days after: outside the 7 day window
    expect(weeklyReport(s, l, NOW).paidPaise).toBe(0);
  });

  it("a reversed payment is not counted", () => {
    const pay = entry({ kind: "payment", amountPaise: -30000, createdAt: ago(1), customerId: "c1" });
    const rev = entry({ kind: "reversal", amountPaise: 30000, createdAt: ago(0.5), customerId: "c1", reversesEntryId: pay.id });
    const l = ledgerOf([CREDIT("c1"), pay, rev]);
    const s = reminder(EMPTY, "rem-1", "c1", ago(3));
    expect(weeklyReport(s, l, NOW).paidPaise).toBe(0);
  });

  it("the line is Hinglish for hi and hinglish, English for en, and states no cause", () => {
    const r = { shared: 6, paidPaise: 420000, paymentCount: 2 };
    const hing = weeklyLine(r, "hinglish");
    expect(hing).toContain("6 yaad dilaye");
    expect(hing).toContain(formatINR(420000));
    expect(weeklyLine(r, "hi")).toBe(hing);
    expect(weeklyLine(r, "en")).toContain("6 reminders shared");
    for (const line of [hing, weeklyLine(r, "en")]) {
      expect(line).not.toMatch(/because|recovered|caus|karan|wajah|se vasool/i);
    }
  });
});
