// K22 §7. Problem detection: overdue and cash-shortage rules, commitments, wording. Every check uses a fixed `now`.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatINR } from "../domain/money";
import { appendEntry, emptyLedger } from "../ledger/ledger";
import type { LedgerState, StoredEntry } from "../ledger/types";
import { next, type CollectionsState, type REvent } from "../collections/state";
import { REPLIES } from "../engine/replies";
import { addCommitment, commitmentsOf, emptyCommitments, proposeCommitment, setCommitmentStatus, type CommitmentState } from "./commitments";
import { PROBLEM_CONFIG } from "./config";
import { detectProblems, fingerprint, presentAlerts, type Alert, type ShortageShort } from "./detect";
import { renderAlert, renderHint } from "./render";

const NOW = "2026-12-13T10:00:00+05:30";
const CUSTOMERS = [{ id: "c1" }, { id: "c2" }, { id: "c3" }];
const OWNER = { role: "owner" as const };
const NO_COLL: CollectionsState = { events: [] };
const NAMES = new Map([["c1", "Test Ramesh"], ["c2", "Test Geeta"], ["c3", "Test Mohan"]]);

let n = 0;
function sale(customerId: string, amountPaise: number, createdAt: string, kind: StoredEntry["kind"] = "credit_sale"): StoredEntry {
  n += 1;
  return {
    id: `t${n}`, shopId: "s1", customerId, kind, amountPaise: kind === "payment" ? -amountPaise : amountPaise,
    reversesEntryId: null, confirmedByUser: true,
    billId: null, createdAt, source: "text", note: null,
  };
}
const ledgerOf = (entries: StoredEntry[]): LedgerState => entries.reduce((s, e) => appendEntry(s, e), emptyLedger());

function withCommitment(amountPaise: number, dueDate: string, id = "k1"): CommitmentState {
  return addCommitment(OWNER, emptyCommitments(), { label: "Test tempo bhada", amountPaise, dueDate }, id, NOW, true);
}

const shortOf = (alerts: Alert[], id = "cash_shortage:2026-12-16"): ShortageShort => {
  const a = alerts.find((x) => x.id === id);
  if (!a || a.code !== "cash_shortage" || a.status !== "short") throw new Error(`no short alert ${id}`);
  return a;
};

describe("overdue detector (K22 §3a)", () => {
  it("raises at the threshold (30 days) as watch, and not one day before", () => {
    const at = detectProblems(ledgerOf([sale("c1", 50000, "2026-11-13T10:00:00+05:30")]), CUSTOMERS, emptyCommitments(), NO_COLL, null, NOW);
    expect(at.alerts).toEqual([expect.objectContaining({ id: "overdue:c1", severity: "watch", daysSincePayment: 30 })]);
    const before = detectProblems(ledgerOf([sale("c1", 50000, "2026-11-14T10:00:00+05:30")]), CUSTOMERS, emptyCommitments(), NO_COLL, null, NOW);
    expect(before.alerts).toEqual([]);
  });

  it("is act at twice the threshold (60 days)", () => {
    const d = detectProblems(ledgerOf([sale("c3", 50000, "2026-10-14T10:00:00+05:30")]), CUSTOMERS, emptyCommitments(), NO_COLL, null, NOW);
    expect(d.alerts[0]).toMatchObject({ code: "overdue", severity: "act", daysSincePayment: 60 });
  });

  it("a balance of zero or less never alerts", () => {
    const d = detectProblems(
      ledgerOf([sale("c1", 50000, "2026-10-01T10:00:00+05:30"), sale("c1", 50000, "2026-10-02T10:00:00+05:30", "payment")]),
      CUSTOMERS, emptyCommitments(), NO_COLL, null, NOW,
    );
    expect(d.alerts).toEqual([]);
  });

  it("a customer with an open reminder is not raised again; no_response reopens them", () => {
    const ledger = ledgerOf([sale("c1", 50000, "2026-10-01T10:00:00+05:30")]);
    let coll: CollectionsState = next(NO_COLL, { type: "queue", reminderId: "r1", customerId: "c1", level: 1 }, NOW);
    expect(detectProblems(ledger, CUSTOMERS, emptyCommitments(), coll, null, NOW).alerts).toEqual([]);
    coll = next(coll, { type: "approve", reminderId: "r1" }, NOW);
    coll = next(coll, { type: "share", reminderId: "r1" }, NOW);
    coll = next(coll, { type: "no_response", reminderId: "r1" }, NOW);
    expect(detectProblems(ledger, CUSTOMERS, emptyCommitments(), coll, null, NOW).alerts).toHaveLength(1);
  });
});

describe("cash shortage detector (K22 §3b)", () => {
  const ledger = ledgerOf([]);

  it("need greater than have raises an alert with the arithmetic", () => {
    const d = detectProblems(ledger, CUSTOMERS, withCommitment(2000000, "2026-12-16"), NO_COLL, { paise: 500000, asOf: "2026-12-13" }, NOW);
    const a = shortOf(d.alerts);
    expect(a).toMatchObject({ needPaise: 2000000, havePaise: 500000, shortfallPaise: 1500000, severity: "act" });
  });

  it("need equal to have raises nothing", () => {
    const d = detectProblems(ledger, CUSTOMERS, withCommitment(2000000, "2026-12-16"), NO_COLL, { paise: 2000000, asOf: "2026-12-13" }, NOW);
    expect(d.alerts).toEqual([]);
  });

  it("no commitments: no alert, and a hint to enter them", () => {
    const d = detectProblems(ledger, CUSTOMERS, emptyCommitments(), NO_COLL, { paise: 0, asOf: "2026-12-13" }, NOW);
    expect(d).toEqual({ alerts: [], hints: ["no_commitments"] });
    expect(renderHint("no_commitments", "hinglish")).toMatch(/cash check/);
  });

  it("cash missing: an unknown alert with no shortfall number", () => {
    const d = detectProblems(ledger, CUSTOMERS, withCommitment(2000000, "2026-12-16"), NO_COLL, null, NOW);
    expect(d.alerts).toEqual([expect.objectContaining({ code: "cash_shortage", status: "unknown", needPaise: 2000000 })]);
    expect(d.alerts[0]).not.toHaveProperty("shortfallPaise");
    expect(renderAlert(d.alerts[0], NAMES, "hinglish")).toMatch(/Cash ki raashi batayein/);
  });

  it("stale cash is flagged but still counted", () => {
    const d = detectProblems(ledger, CUSTOMERS, withCommitment(2000000, "2026-12-16"), NO_COLL, { paise: 500000, asOf: "2026-12-05" }, NOW);
    expect(shortOf(d.alerts)).toMatchObject({ cashStale: true, havePaise: 500000 });
    expect(renderAlert(d.alerts[0], NAMES, "en")).toMatch(/may be old/);
  });

  it("a promise dated on or before D closes the gap", () => {
    const l = ledgerOf([sale("c2", 1500000, "2026-10-01T10:00:00+05:30")]);
    let coll = next(NO_COLL, { type: "queue", reminderId: "r1", customerId: "c2", level: 1 }, NOW);
    coll = next(coll, { type: "approve", reminderId: "r1" }, NOW);
    coll = next(coll, { type: "share", reminderId: "r1" }, NOW);
    const promise: Omit<REvent, "at"> = { type: "promise", reminderId: "r1", promisedOn: "2026-12-15" };
    coll = next(coll, promise, NOW);
    const d = detectProblems(l, CUSTOMERS, withCommitment(2000000, "2026-12-16"), coll, { paise: 500000, asOf: "2026-12-13" }, NOW);
    expect(d.alerts).toEqual([]);
  });

  it("a promise dated after D is ignored", () => {
    const l = ledgerOf([sale("c2", 1500000, "2026-10-01T10:00:00+05:30")]);
    let coll = next(NO_COLL, { type: "queue", reminderId: "r1", customerId: "c2", level: 1 }, NOW);
    coll = next(coll, { type: "approve", reminderId: "r1" }, NOW);
    coll = next(coll, { type: "share", reminderId: "r1" }, NOW);
    coll = next(coll, { type: "promise", reminderId: "r1", promisedOn: "2026-12-20" }, NOW);
    const d = detectProblems(l, CUSTOMERS, withCommitment(2000000, "2026-12-16"), coll, { paise: 500000, asOf: "2026-12-13" }, NOW);
    expect(shortOf(d.alerts)).toMatchObject({ promisesPaise: 0, shortfallPaise: 1500000 });
  });

  it("no forecast: a strong payment history with no promises adds no expected collections", () => {
    const history = ledgerOf([
      sale("c2", 300000, "2026-09-01T10:00:00+05:30"), sale("c2", 300000, "2026-09-01T11:00:00+05:30", "payment"),
      sale("c2", 300000, "2026-10-01T10:00:00+05:30"), sale("c2", 300000, "2026-10-01T11:00:00+05:30", "payment"),
    ]);
    const d = detectProblems(history, CUSTOMERS, withCommitment(2000000, "2026-12-16"), NO_COLL, { paise: 500000, asOf: "2026-12-13" }, NOW);
    expect(shortOf(d.alerts)).toMatchObject({ promisesPaise: 0, havePaise: 500000 });
  });

  it("the cover list names overdue customers, largest first, until the shortfall is covered", () => {
    const l = ledgerOf([sale("c1", 900000, "2026-10-01T10:00:00+05:30"), sale("c3", 400000, "2026-10-01T10:00:00+05:30")]);
    const d = detectProblems(l, CUSTOMERS, withCommitment(2000000, "2026-12-16"), NO_COLL, { paise: 500000, asOf: "2026-12-13" }, NOW);
    expect(shortOf(d.alerts).cover).toEqual([{ customerId: "c1", balancePaise: 900000 }, { customerId: "c3", balancePaise: 400000 }]);
  });

  it("property: shortfall is an integer at least zero and equals need minus have from the alert's own inputs", () => {
    let s = 7;
    const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    for (let i = 0; i < 200; i += 1) {
      let c: CommitmentState = emptyCommitments();
      const k = 1 + Math.floor(rnd() * 4);
      for (let j = 0; j < k; j += 1) {
        const day = 13 + Math.floor(rnd() * 10);
        c = addCommitment(OWNER, c, { label: "x", amountPaise: 1 + Math.floor(rnd() * 3000000), dueDate: `2026-12-${String(day).padStart(2, "0")}` }, `k${i}-${j}`, NOW, true);
      }
      const cash = { paise: Math.floor(rnd() * 2000000), asOf: "2026-12-13" };
      const d = detectProblems(ledgerOf([]), CUSTOMERS, c, NO_COLL, cash, NOW);
      for (const a of d.alerts) {
        if (a.code !== "cash_shortage" || a.status !== "short") continue;
        expect(Number.isInteger(a.shortfallPaise) && a.shortfallPaise >= 0).toBe(true);
        expect(a.shortfallPaise).toBe(a.needPaise - a.havePaise);
        expect(a.havePaise).toBe(a.cashOnHandPaise + a.promisesPaise);
      }
    }
  });
});

describe("determinism, noise and dismissal (K22 §3c)", () => {
  it("same input, same output", () => {
    const l = ledgerOf([sale("c1", 50000, "2026-10-01T10:00:00+05:30")]);
    const c = withCommitment(2000000, "2026-12-16");
    const cash = { paise: 500000, asOf: "2026-12-13" };
    expect(detectProblems(l, CUSTOMERS, c, NO_COLL, cash, NOW)).toEqual(detectProblems(l, CUSTOMERS, c, NO_COLL, cash, NOW));
  });

  it("more than five alerts show five and count the rest", () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ id: `c${i}` }));
    const l = ledgerOf(many.map((c, i) => sale(c.id, 10000 + i, "2026-10-01T10:00:00+05:30")));
    const d = detectProblems(l, many, emptyCommitments(), NO_COLL, null, NOW);
    const p = presentAlerts(d.alerts, {});
    expect(p.shown).toHaveLength(PROBLEM_CONFIG.maxShown.value);
    expect(p.more).toBe(2);
  });

  it("a dismissed alert stays dismissed until its balance changes", () => {
    const l1 = ledgerOf([sale("c1", 50000, "2026-10-01T10:00:00+05:30")]);
    const a1 = detectProblems(l1, CUSTOMERS, emptyCommitments(), NO_COLL, null, NOW).alerts[0];
    const dismissed = { [a1.id]: fingerprint(a1) };
    expect(presentAlerts([a1], dismissed).shown).toEqual([]);
    const l2 = ledgerOf([sale("c1", 50000, "2026-10-01T10:00:00+05:30"), sale("c1", 1000, "2026-10-02T10:00:00+05:30")]);
    const a2 = detectProblems(l2, CUSTOMERS, emptyCommitments(), NO_COLL, null, NOW).alerts[0];
    expect(presentAlerts([a2], dismissed).shown).toEqual([a2]);
  });

  it("the detector module contains no Date.now, no fetch and no model import", () => {
    for (const f of ["detect.ts", "commitments.ts", "config.ts"]) {
      const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
      expect(src, f).not.toMatch(/Date\.now/);
      expect(src, f).not.toMatch(/\bfetch\s*\(/);
      expect(src, f).not.toMatch(/from "\.\.\/model/);
    }
  });
});

describe("commitments (K22 §2)", () => {
  it("creation needs the owner's confirmation (L3)", () => {
    expect(() => addCommitment(OWNER, emptyCommitments(), { label: "a", amountPaise: 100, dueDate: "2026-12-16" }, "k", NOW, false)).toThrow(/confirmation/);
  });

  it("only the owner can add or change a commitment (K10)", () => {
    const draft = { label: "a", amountPaise: 100, dueDate: "2026-12-16" };
    expect(() => addCommitment({ role: "counter" as const }, emptyCommitments(), draft, "k", NOW, true)).toThrow(/only the owner/);
    const c = withCommitment(100, "2026-12-16");
    expect(() => setCommitmentStatus({ role: "counter" as const }, c, "k1", "paid", NOW)).toThrow(/only the owner/);
  });

  it("amounts are integer paise: a fractional or string amount is clarified, never stored", () => {
    expect(proposeCommitment({ label: "a", amountPaise: 1234.5, dueDate: "2026-12-16" })).toEqual({ kind: "clarify", reason: "amount" });
    expect(proposeCommitment({ label: "a", amountPaise: "2000", dueDate: "2026-12-16" })).toEqual({ kind: "clarify", reason: "amount" });
    expect(() => addCommitment(OWNER, emptyCommitments(), { label: "a", amountPaise: 1.5, dueDate: "2026-12-16" }, "k", NOW, true)).toThrow(/amount/);
  });

  it("an unclear date or missing label is clarified", () => {
    expect(proposeCommitment({ label: "a", amountPaise: 100, dueDate: "16/12/2026" })).toEqual({ kind: "clarify", reason: "due_date" });
    expect(proposeCommitment({ label: "  ", amountPaise: 100, dueDate: "2026-12-16" })).toEqual({ kind: "clarify", reason: "label" });
  });

  it("status changes append an event; a paid commitment is not edited again", () => {
    const c = withCommitment(100, "2026-12-16");
    const paid = setCommitmentStatus(OWNER, c, "k1", "paid", NOW);
    expect(paid.events).toHaveLength(2);
    expect(commitmentsOf(paid)[0].status).toBe("paid");
    expect(() => setCommitmentStatus(OWNER, paid, "k1", "cancelled", NOW)).toThrow(/already paid/);
  });
});

describe("wording (K22 §4)", () => {
  it("every problem key exists in all three languages", () => {
    const keys = Object.keys(REPLIES.en).filter((k) => k.startsWith("problem_")).sort();
    expect(keys.length).toBeGreaterThan(0);
    for (const lang of ["hinglish", "hi"] as const) {
      expect(Object.keys(REPLIES[lang]).filter((k) => k.startsWith("problem_")).sort()).toEqual(keys);
    }
  });

  it("no forbidden status word, and the shortfall in the text is the one on the alert", () => {
    const l = ledgerOf([sale("c1", 50000, "2026-10-01T10:00:00+05:30")]);
    const d = detectProblems(l, CUSTOMERS, withCommitment(2000000, "2026-12-16"), NO_COLL, { paise: 500000, asOf: "2026-12-05" }, NOW);
    for (const lang of ["en", "hinglish", "hi"] as const) {
      for (const a of d.alerts) {
        const text = renderAlert(a, NAMES, lang);
        expect(text, lang).not.toMatch(/\b(approved|submitted|filed|guaranteed)\b/i);
        if (a.code === "cash_shortage" && a.status === "short") expect(text).toContain(formatINR(a.shortfallPaise));
      }
    }
  });
});
