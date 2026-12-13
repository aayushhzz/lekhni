// K21 §8 checks: eligibility, state machine, idempotence, property, no-write, templates, rebuild, share.
import { describe, expect, it, vi } from "vitest";
import { appendEntry, emptyLedger } from "../ledger/ledger";
import type { LedgerState, StoredEntry } from "../ledger/types";
import { formatINR } from "../domain/money";
import { COLLECTIONS_CONFIG } from "./config";
import { applyPlan, planCollections } from "./plan";
import { approveReminder, shareReminder } from "./share";
import { next, project, remindersOf, sweepNoResponse, type CollectionsState } from "./state";
import { TEMPLATES, draftReminder, findForbidden } from "./templates";
import type { Actor } from "../auth/writes";

const NOW = "2026-12-13T10:00:00+05:30";
const DAY = 86_400_000;
const daysAgo = (k: number) => new Date(Date.parse(NOW) - k * DAY).toISOString();
const ACTOR: Actor = { memberId: "m1", shopId: "s1", role: "owner" };
const CONSENT = { at: "2026-11-01T10:00:00+05:30", recordedBy: "m1" };
const PHONE = "+919812345678"; // invented test number

type Cust = { id: string; name: string; phone: string | null; consent: typeof CONSENT | null; deletedAt: string | null };
const cust = (id: string, over: Partial<Cust> = {}): Cust => ({ id, name: `Test ${id}`, phone: PHONE, consent: CONSENT, deletedAt: null, ...over });

let n = 0;
function entry(p: Partial<StoredEntry> & Pick<StoredEntry, "kind" | "amountPaise" | "createdAt" | "customerId">): StoredEntry {
  n += 1;
  return { id: `e${n}`, shopId: "s1", reversesEntryId: null, confirmedByUser: true, billId: null, source: "text", note: null, ...p };
}
const ledgerOf = (entries: StoredEntry[]): LedgerState => entries.reduce((s, e) => appendEntry(s, e), emptyLedger());
/** Overdue credit: 600 rupees given 73 days ago, nothing paid since. */
const OVERDUE = (id: string, paise = 60000) => entry({ kind: "credit_sale", amountPaise: paise, createdAt: daysAgo(73), customerId: id });
const EMPTY: CollectionsState = { events: [] };

describe("K21 §2 eligibility: each rule on its own flips the result", () => {
  const base = () => ({ ledger: ledgerOf([OVERDUE("c1")]), customers: [cust("c1")], collections: EMPTY });
  const queued = (p: ReturnType<typeof planCollections>) => p.queue.map((x) => x.customerId);

  it("the base case is queued", () => {
    const b = base();
    expect(queued(planCollections(b.ledger, b.customers, b.collections, NOW))).toEqual(["c1"]);
  });

  it("no consent: not queued, listed under noPhone", () => {
    const p = planCollections(base().ledger, [cust("c1", { consent: null })], EMPTY, NOW);
    expect(queued(p)).toEqual([]);
    expect(p.noPhone.map((x) => x.customerId)).toEqual(["c1"]);
  });

  it("no phone number on record: not queued", () => {
    const p = planCollections(base().ledger, [cust("c1", { phone: null })], EMPTY, NOW);
    expect(queued(p)).toEqual([]);
  });

  it("below the minimum balance: not queued", () => {
    const l = ledgerOf([entry({ kind: "credit_sale", amountPaise: COLLECTIONS_CONFIG.minPaise.value - 100, createdAt: daysAgo(73), customerId: "c1" })]);
    expect(queued(planCollections(l, [cust("c1")], EMPTY, NOW))).toEqual([]);
  });

  it("not overdue (given 3 days ago): not queued", () => {
    const l = ledgerOf([entry({ kind: "credit_sale", amountPaise: 60000, createdAt: daysAgo(3), customerId: "c1" })]);
    expect(queued(planCollections(l, [cust("c1")], EMPTY, NOW))).toEqual([]);
  });

  it("negative balance (advance held): not queued", () => {
    const l = ledgerOf([OVERDUE("c1", 60000), entry({ kind: "payment", amountPaise: -70000, createdAt: daysAgo(1), customerId: "c1" })]);
    expect(queued(planCollections(l, [cust("c1")], EMPTY, NOW))).toEqual([]);
  });

  it("deleted customer: not queued", () => {
    const b = base();
    expect(queued(planCollections(b.ledger, [cust("c1", { deletedAt: daysAgo(1) })], EMPTY, NOW))).toEqual([]);
  });

  it("snoozed and not yet due: not queued; due after the snooze ends: woken", () => {
    let s = next(EMPTY, { type: "queue", reminderId: "r1", customerId: "c1", level: 1 }, daysAgo(2));
    s = next(s, { type: "snooze", reminderId: "r1", until: daysAgo(-2) }, daysAgo(1));
    const b = base();
    expect(queued(planCollections(b.ledger, b.customers, s, NOW))).toEqual([]);
    const later = daysAgo(-3);
    const due = planCollections(b.ledger, b.customers, s, later);
    expect(due.queue).toEqual([expect.objectContaining({ reminderId: "r1", wake: true, isNew: false })]);
  });

  it("do not remind: not queued, even after the gap", () => {
    let s = next(EMPTY, { type: "queue", reminderId: "r1", customerId: "c1", level: 1 }, daysAgo(30));
    s = next(s, { type: "do_not_remind", reminderId: "r1" }, daysAgo(29));
    const b = base();
    expect(queued(planCollections(b.ledger, b.customers, s, NOW))).toEqual([]);
  });

  it("reminded within minGapDays: not queued", () => {
    let s = next(EMPTY, { type: "queue", reminderId: "r1", customerId: "c1", level: 1 }, daysAgo(4));
    s = next(s, { type: "approve", reminderId: "r1" }, daysAgo(4));
    s = next(s, { type: "share", reminderId: "r1" }, daysAgo(3));
    s = next(s, { type: "close", reminderId: "r1", reason: "told us" }, daysAgo(3));
    const b = base();
    expect(queued(planCollections(b.ledger, b.customers, s, NOW))).toEqual([]);
  });

  it("three reminders shared in 30 days: not queued (monthly cap)", () => {
    let s = EMPTY;
    for (const [id, k] of [["r1", 24], ["r2", 16], ["r3", 8]] as const) {
      s = next(s, { type: "queue", reminderId: id, customerId: "c1", level: 1 }, daysAgo(k));
      s = next(s, { type: "approve", reminderId: id }, daysAgo(k));
      s = next(s, { type: "share", reminderId: id }, daysAgo(k));
      s = next(s, { type: "close", reminderId: id, reason: "done" }, daysAgo(k));
    }
    const b = base();
    expect(queued(planCollections(b.ledger, b.customers, s, NOW))).toEqual([]);
  });

  it("already approved or shared (in flight): not queued again", () => {
    const s = next(next(EMPTY, { type: "queue", reminderId: "r1", customerId: "c1", level: 1 }, daysAgo(1)), { type: "approve", reminderId: "r1" }, daysAgo(1));
    const b = base();
    expect(queued(planCollections(b.ledger, b.customers, s, NOW))).toEqual([]);
  });
});

describe("K21 §3 state machine", () => {
  const queue = (s: CollectionsState) => next(s, { type: "queue", reminderId: "r1", customerId: "c1", level: 1 }, NOW);

  it("walks the legal path queued → approved → shared → promised → closed", () => {
    let s = queue(EMPTY);
    s = next(s, { type: "approve", reminderId: "r1" }, NOW);
    s = next(s, { type: "share", reminderId: "r1" }, NOW);
    s = next(s, { type: "promise", reminderId: "r1", reason: "Kal dunga" }, NOW);
    s = next(s, { type: "close", reminderId: "r1", reason: "promised" }, NOW);
    expect(project(s)[0]).toMatchObject({ status: "closed", outcome: "promised", closeReason: "promised" });
  });

  it("every illegal pair throws and leaves the state unchanged", () => {
    const s = queue(EMPTY);
    const before = JSON.stringify(s);
    const illegal: [string, () => unknown][] = [
      ["share before approve", () => next(s, { type: "share", reminderId: "r1" }, NOW)],
      ["approve a second time", () => next(next(s, { type: "approve", reminderId: "r1" }, NOW), { type: "approve", reminderId: "r1" }, NOW)],
      ["promise from queued", () => next(s, { type: "promise", reminderId: "r1", reason: "x" }, NOW)],
      ["unknown reminder", () => next(s, { type: "approve", reminderId: "nope" }, NOW)],
      ["second open reminder for the customer", () => queue(s)],
      ["snooze into the past", () => next(s, { type: "snooze", reminderId: "r1", until: daysAgo(1) }, NOW)],
      ["wake a reminder that is not snoozed", () => next(s, { type: "wake", reminderId: "r1" }, NOW)],
      ["close without a reason", () => next(next(s, { type: "approve", reminderId: "r1" }, NOW), { type: "close", reminderId: "r1", reason: " " }, NOW)],
    ];
    for (const [name, fn] of illegal) expect(fn, name).toThrow(RangeError);
    expect(JSON.stringify(s)).toBe(before);
  });

  it("a snoozed reminder wakes only after its time", () => {
    let s = queue(EMPTY);
    s = next(s, { type: "snooze", reminderId: "r1", until: daysAgo(-1) }, NOW);
    expect(() => next(s, { type: "wake", reminderId: "r1" }, NOW)).toThrow(RangeError);
    expect(project(next(s, { type: "wake", reminderId: "r1" }, daysAgo(-2)))[0].status).toBe("queued");
  });

  it("no_response after followUpDays becomes closed, and the next reminder is one level up", () => {
    let s = queue(EMPTY);
    s = next(s, { type: "approve", reminderId: "r1" }, daysAgo(8));
    s = next(s, { type: "share", reminderId: "r1" }, daysAgo(8)); // 8 days: past followUpDays and the 7-day gap
    s = sweepNoResponse(s, NOW);
    expect(remindersOf(s, "c1")[0]).toMatchObject({ status: "closed", outcome: "no_response" });
    const again = planCollections(ledgerOf([OVERDUE("c1")]), [cust("c1")], s, NOW);
    expect(again.queue[0]).toMatchObject({ customerId: "c1", level: 2, isNew: true });
  });
});

describe("K21 §5 idempotence", () => {
  it("planning twice on one date gives equal output, and applying twice adds nothing", () => {
    const l = ledgerOf([OVERDUE("c1"), OVERDUE("c2", 90000)]);
    const cs = [cust("c1"), cust("c2")];
    const p1 = planCollections(l, cs, EMPTY, NOW);
    const p2 = planCollections(l, cs, EMPTY, NOW);
    expect(p2).toEqual(p1);
    const once = applyPlan(EMPTY, p1, NOW);
    const twice = applyPlan(once, planCollections(l, cs, once, NOW), NOW);
    expect(twice).toEqual(once);
    expect(project(twice)).toHaveLength(2);
    expect(planCollections(l, cs, once, NOW).queue.map((x) => x.customerId)).toEqual(["c2", "c1"]);
  });

  it("the daily cap queues the largest balances and counts the rest", () => {
    const ids = Array.from({ length: COLLECTIONS_CONFIG.dailyCap.value + 2 }, (_, i) => `c${i}`);
    const l = ledgerOf(ids.map((id, i) => OVERDUE(id, 10000 + i * 100)));
    const p = planCollections(l, ids.map((id) => cust(id)), EMPTY, NOW);
    expect(p.queue).toHaveLength(COLLECTIONS_CONFIG.dailyCap.value);
    expect(p.more).toBe(2);
    expect(p.queue[0].customerId).toBe(ids[ids.length - 1]);
  });
});

describe("K21 property: random ledgers", () => {
  // Seeded generator so the run is the same every time.
  let seed = 42;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

  it("no queued customer lacks consent, and no plan item has a balance of zero or less", () => {
    for (let run = 0; run < 200; run++) {
      const cs = Array.from({ length: 6 }, (_, i) => cust(`p${i}`, {
        phone: rnd() < 0.8 ? PHONE : null,
        consent: rnd() < 0.7 ? CONSENT : null,
      }));
      const entries: StoredEntry[] = [];
      for (const c of cs) {
        const k = 1 + Math.floor(rnd() * 3);
        for (let j = 0; j < k; j++) {
          const days = Math.floor(rnd() * 120);
          const kind = rnd() < 0.7 ? "credit_sale" : "payment";
          const amount = kind === "credit_sale" ? 1000 + Math.floor(rnd() * 90000) : -(1000 + Math.floor(rnd() * 90000));
          entries.push(entry({ kind, amountPaise: amount, createdAt: daysAgo(days), customerId: c.id }));
        }
      }
      const l = ledgerOf(entries);
      const p = planCollections(l, cs, EMPTY, NOW);
      const byId = new Map(cs.map((c) => [c.id, c]));
      for (const it2 of p.queue) {
        const c = byId.get(it2.customerId)!;
        expect(c.phone && c.consent).toBeTruthy();
        expect(it2.balancePaise).toBeGreaterThan(0);
      }
    }
  });
});

describe("K21 §8 no-write (A3): the ledger is unchanged by planning, approving and sharing", () => {
  it("deep-equal before and after", async () => {
    const l = ledgerOf([OVERDUE("c1")]);
    const snapshot = JSON.parse(JSON.stringify(l));
    const cs = [cust("c1")];
    const p = planCollections(l, cs, EMPTY, NOW);
    let s = applyPlan(EMPTY, p, NOW);
    s = approveReminder(ACTOR, s, p.queue[0].reminderId, NOW);
    await shareReminder({
      actor: ACTOR, state: s, reminderId: p.queue[0].reminderId, ledger: l, customers: cs, shopName: "Test Kirana", upiId: null,
      lang: "hinglish", now: NOW, env: { share: async () => {}, copy: async () => {} },
    });
    expect(l).toEqual(snapshot);
  });
});

describe("K21 §4 templates", () => {
  const base = { shopName: "Test Kirana", customerName: "Test Ramesh", balancePaise: 123456, upiId: "test.shop@examplebank" };

  it("every key exists in en, hinglish and hi, at all three levels", () => {
    expect(Object.keys(TEMPLATES).sort()).toEqual(["en", "hi", "hinglish"]);
    for (const lang of ["en", "hinglish", "hi"] as const) {
      expect(Object.keys(TEMPLATES[lang]).sort()).toEqual(["1", "2", "3"]);
    }
  });

  it("no threat, legal, penalty or status words in any template, with or without a link", () => {
    for (const lang of ["en", "hinglish", "hi"] as const) {
      for (const level of [1, 2, 3] as const) {
        expect(findForbidden(draftReminder({ ...base, lang, level })), `${lang}/${level}`).toEqual([]);
        expect(findForbidden(draftReminder({ ...base, lang, level, upiId: null })), `${lang}/${level} no link`).toEqual([]);
      }
    }
  });

  it("the amount in the text equals the ledger balance, formatted once", () => {
    for (const lang of ["en", "hinglish", "hi"] as const) {
      const text = draftReminder({ ...base, lang, level: 2 });
      expect(text).toContain(formatINR(123456));
    }
  });

  it("the UPI link carries the balance, and there is no link without a valid UPI ID", () => {
    expect(draftReminder({ ...base, lang: "en", level: 1 })).toContain("am=1234.56");
    expect(draftReminder({ ...base, lang: "en", level: 1, upiId: null })).not.toMatch(/upi:\/\//);
    expect(draftReminder({ ...base, lang: "en", level: 1, upiId: "not a upi id" })).not.toMatch(/upi:\/\//);
  });

  it("refuses a zero or negative balance", () => {
    expect(() => draftReminder({ ...base, lang: "en", level: 1, balancePaise: 0 })).toThrow(RangeError);
  });
});

describe("K21 §3 share (A2, T3): owner tap, text rebuilt from the ledger", () => {
  const setup = () => {
    const l = ledgerOf([OVERDUE("c1", 60000)]);
    const cs = [cust("c1")];
    const p = planCollections(l, cs, EMPTY, NOW);
    const id = p.queue[0].reminderId;
    return { l, cs, id, s: applyPlan(EMPTY, p, NOW) };
  };
  const env = () => ({ share: vi.fn(async (_d: { text: string }) => {}), copy: vi.fn(async (_t: string) => {}) });

  it("the share sheet is not opened before approve, and opens once after it", async () => {
    const { l, cs, id, s } = setup();
    const e = env();
    await expect(shareReminder({ actor: ACTOR, state: s, reminderId: id, ledger: l, customers: cs, shopName: "Test Kirana", upiId: null, lang: "en", now: NOW, env: e })).rejects.toThrow(RangeError);
    expect(e.share).not.toHaveBeenCalled();
    const approved = approveReminder(ACTOR, s, id, NOW);
    expect(e.share).not.toHaveBeenCalled();
    const out = await shareReminder({ actor: ACTOR, state: approved, reminderId: id, ledger: l, customers: cs, shopName: "Test Kirana", upiId: null, lang: "en", now: NOW, env: e });
    expect(e.share).toHaveBeenCalledTimes(1);
    expect(out.result).toBe("shared");
    expect(project(out.state)[0].status).toBe("shared");
  });

  it("a cancelled share changes nothing", async () => {
    const { l, cs, id, s } = setup();
    const approved = approveReminder(ACTOR, s, id, NOW);
    const abort = Object.assign(new Error("cancel"), { name: "AbortError" });
    const out = await shareReminder({ actor: ACTOR, state: approved, reminderId: id, ledger: l, customers: cs, shopName: "T", upiId: null, lang: "en", now: NOW, env: { share: async () => { throw abort; }, copy: async () => {} } });
    expect(out.result).toBe("cancelled");
    expect(out.state).toBe(approved);
  });

  it("a payment recorded after approval changes the amount in the text (rebuild)", async () => {
    const { l, cs, id, s } = setup();
    const approved = approveReminder(ACTOR, s, id, NOW);
    const paid = ledgerOf([OVERDUE("c1", 60000), entry({ kind: "payment", amountPaise: -10000, createdAt: NOW, customerId: "c1" })]);
    const e = env();
    const out = await shareReminder({ actor: ACTOR, state: approved, reminderId: id, ledger: paid, customers: cs, shopName: "Test Kirana", upiId: null, lang: "en", now: NOW, env: e });
    expect(out.text).toContain(formatINR(50000));
    expect(out.text).not.toContain(formatINR(60000));
  });

  it("fully paid after approval: the reminder is dropped and closed, nothing is shared", async () => {
    const { l, cs, id, s } = setup();
    const approved = approveReminder(ACTOR, s, id, NOW);
    const paid = ledgerOf([OVERDUE("c1", 60000), entry({ kind: "payment", amountPaise: -60000, createdAt: NOW, customerId: "c1" })]);
    const e = env();
    const out = await shareReminder({ actor: ACTOR, state: approved, reminderId: id, ledger: paid, customers: cs, shopName: "T", upiId: null, lang: "en", now: NOW, env: e });
    expect(out.result).toBe("dropped");
    expect(e.share).not.toHaveBeenCalled();
    expect(project(out.state)[0]).toMatchObject({ status: "closed", closeReason: "paid_before_share" });
  });

  it("consent withdrawn after approval: dropped, nothing is shared", async () => {
    const { l, id, s } = setup();
    const approved = approveReminder(ACTOR, s, id, NOW);
    const e = env();
    const out = await shareReminder({ actor: ACTOR, state: approved, reminderId: id, ledger: l, customers: [cust("c1", { consent: null })], shopName: "T", upiId: null, lang: "en", now: NOW, env: e });
    expect(out.result).toBe("dropped");
    expect(e.share).not.toHaveBeenCalled();
  });
});
