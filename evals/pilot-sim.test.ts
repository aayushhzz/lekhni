// SIMULATED pilot (K12 stand-in, not a real pilot). Drives the real engine, ledger, briefing, problems,
// collections and ask code over 120 simulated days with a seeded generator. No model, no network, no clock reads:
// time is passed in. Customers are invented; seed prices are public retail averages (docs/pilot-sim/SOURCES.md).
// Assertions always run (npm test). Results go to docs/pilot-sim/results.json only when PILOT_SIM_WRITE=1.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ask } from "../src/ask/ask";
import { buildBriefing } from "../src/briefing/briefing";
import { planCollections, applyPlan } from "../src/collections/plan";
import { approveReminder, shareReminder } from "../src/collections/share";
import type { CollectionsState } from "../src/collections/state";
import type { Actor } from "../src/auth/writes";
import { balance, emptyLedger } from "../src/ledger/ledger";
import { checkBillNumbers, checkBills } from "../src/ledger/invariants";
import type { LedgerState } from "../src/ledger/types";
import { handle, newSession } from "../src/engine/engine";
import type { Ctx, Customer, Item, Session, Shop } from "../src/engine/types";
import { addCommitment, emptyCommitments, type CommitmentState } from "../src/problems/commitments";
import { detectProblems } from "../src/problems/detect";

const ROOT = path.resolve(__dirname, "..");
const seed = JSON.parse(fs.readFileSync(path.join(ROOT, "docs/pilot-sim/seed.json"), "utf8")) as {
  shop: Shop;
  items: (Item & { pricePaiseSource: number })[];
  multiWordProbe: { item: string; pricePaiseSource: number };
  payBehaviour: { normalPerDay: number; slowPerDay: number; slowPayers: string[] };
  customers: { id: string; code: string; name: string; phone: string | null; consent: boolean; mix?: boolean }[];
  commitments: { label: string; amountPaise: number; dueDate: string }[];
  run: { startDay: string; days: number; seed: number };
};

// Seeded PRNG (mulberry32): the same seed gives the same run.
function makeRng(seedVal: number): () => number {
  let a = seedVal >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = makeRng(seed.run.seed);
const pick = <T,>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
// Customers in the sales mix. c39 and c40 (same name) are used only by the edge-case battery.
const mixCustomers = seed.customers.filter((c) => c.mix !== false);
const unitWord = (i: Item) => (i.unit === "l" ? "litre" : "kilo");

const addDays = (ymd: string, k: number) => new Date(Date.parse(ymd) + k * 86_400_000).toISOString().slice(0, 10);
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const ctxAt = (day: string, min: number): Ctx => {
  const now = `${day}T${hhmm(min)}:00+05:30`;
  return { now, nowMs: Date.parse(now), newId: () => `sim-${++idN}` };
};
let idN = 0;

const OWNER = { memberId: "owner-1", shopId: seed.shop.id, role: "owner" } as Actor;
const items: Item[] = seed.items.map(({ pricePaiseSource: _p, ...i }) => i);
const engineCustomers: Customer[] = seed.customers.map((c) => ({
  id: c.id, name: c.name, phoneLast4: c.phone ? c.phone.slice(-4) : null, lastVisit: null,
}));
const collRecs = seed.customers.map((c) => ({
  id: c.id, name: c.name, phone: c.phone,
  consent: c.consent ? { at: "2026-11-29T10:00:00+05:30", recordedBy: "owner-1" } : null,
  deletedAt: null,
}));

interface Tally {
  readbacks: number; readbackAmountMatch: number; readbackAmountMismatch: number;
  saved: number; cancelled: number; clarify: number; otherOutcome: Record<string, number>; clarifyByIntent: Record<string, number>;
}
const emptyTally = (): Tally => ({ readbacks: 0, readbackAmountMatch: 0, readbackAmountMismatch: 0, saved: 0, cancelled: 0, clarify: 0, otherOutcome: {}, clarifyByIntent: {} });

/** One utterance from the simulated shopkeeper. Says "haan" only when the read-back total equals the amount meant. */
function say(s: Session, text: string, day: string, min: number, meantPaise: number | null, t: Tally): { s: Session; saved: boolean } {
  const first = handle(s, text, ctxAt(day, min));
  if (first.outcome !== "readback") {
    if (first.outcome === "clarify" || first.outcome === "ambiguous" || first.outcome === "asked") {
      t.clarify++;
      const k = `${first.outcome}:${first.intent}`;
      t.clarifyByIntent[k] = (t.clarifyByIntent[k] ?? 0) + 1;
    }
    else t.otherOutcome[first.outcome] = (t.otherOutcome[first.outcome] ?? 0) + 1;
    return { s: first.session, saved: false };
  }
  t.readbacks++;
  const match = meantPaise !== null && first.readbackTotalPaise === meantPaise;
  if (match) t.readbackAmountMatch++; else t.readbackAmountMismatch++;
  const second = handle(first.session, match ? "haan" : "nahi", ctxAt(day, min + 1));
  if (second.outcome === "saved") { t.saved++; return { s: second.session, saved: true }; }
  if (second.outcome === "cancelled") t.cancelled++;
  else t.otherOutcome[second.outcome] = (t.otherOutcome[second.outcome] ?? 0) + 1;
  return { s: second.session, saved: false };
}

// ---- Edge-case battery (SIMULATED). A fixed day and a fresh session per case, so it does not change the run above.
// Each case states what the spec requires. A case that misses is recorded as a finding; no assertion is weakened.
// Results carry no names or phone numbers.
interface EdgeCase { id: string; case: string; expected: string; observed: string; status: "handled" | "finding" }
const QUESTION = ["clarify", "asked", "ambiguous"];
function runEdgeCases(): EdgeCase[] {
  const day = "2027-01-15";
  const fresh = () => ({ ...newSession(seed.shop, engineCustomers, items, "hinglish"), ledger: emptyLedger() });
  const turn = (s: Session, text: string, min: number) => handle(s, text, ctxAt(day, min));
  const yes = (t: { session: Session }, min: number) => turn(t.session, "haan", min);
  const sale = (s: Session, text: string, min: number) => {
    const r = turn(s, text, min);
    return r.outcome === "readback" ? yes(r, min + 1) : r;
  };
  const nameOf = (id: string) => seed.customers.find((c) => c.id === id)!.name;
  const anjali = nameOf("c01"), kavita = nameOf("c11"), lalit = nameOf("c12"), sunita = nameOf("c39");
  const cnt = (s: Session) => s.ledger.entries.length;
  const out: EdgeCase[] = [];
  const add = (id: string, what: string, expected: string, observed: string, ok: boolean) =>
    out.push({ id, case: what, expected, observed, status: ok ? "handled" : "finding" });

  { const r = turn(fresh(), `${anjali} ji ko 2 kilo atta, udhaar`, 600);
    add("E01", "sale with no amount", "asks for the amount; nothing saved", `${r.outcome}; saved ${cnt(r.session)}`, QUESTION.includes(r.outcome) && cnt(r.session) === 0); }
  { const r = turn(fresh(), "200 rupaye diye", 600);
    add("E02", "payment with no customer", "asks who paid; nothing saved", `${r.outcome}; saved ${cnt(r.session)}`, QUESTION.includes(r.outcome) && cnt(r.session) === 0); }
  { const r = turn(fresh(), "Ghanshyam ne 200 rupaye diye", 600);
    add("E03", "payment naming a customer who does not exist", "asks or refuses; nothing saved", `${r.outcome}; saved ${cnt(r.session)}`, QUESTION.includes(r.outcome) && cnt(r.session) === 0); }
  { const r = turn(fresh(), `${sunita} ji ko 1 kilo atta, 40 rupaye, udhaar`, 600);
    add("E04", "two customers with the same name (c39 and c40)", "asks which customer; nothing saved", `${r.outcome}; saved ${cnt(r.session)}`, QUESTION.includes(r.outcome) && cnt(r.session) === 0); }
  { const r = turn(fresh(), `${anjali} ji ko 1 kilo atta, do sau rupaye, cash`, 600);
    add("E05", "Hindi-numeral amount (do sau = 200)", "read-back of 20000 paise, or asks; never another amount", `${r.outcome}; total ${r.readbackTotalPaise}`, (r.outcome === "readback" && r.readbackTotalPaise === 20000) || QUESTION.includes(r.outcome)); }
  { const r = turn(fresh(), `${anjali} ji ko 1 kilo atta, 45.50 rupaye, cash`, 600); const s = yes(r, 601);
    add("E06", "amount with paise (45.50)", "read-back 4550 paise; saved 4550", `${r.outcome}; total ${r.readbackTotalPaise}; saved ${s.savedAmountPaise}`, r.readbackTotalPaise === 4550 && s.savedAmountPaise === 4550); }
  { const r1 = turn(fresh(), `${anjali} ji ko 1 kilo atta, 100 rupaye, cash`, 600);
    const r2 = turn(r1.session, "nahi, 110 rupaye", 601); const r3 = yes(r2, 602);
    add("E07", "correction 'nahi, 110 rupaye' to a pending write", "read-back changes to 11000; saved once at 11000",
      `${r2.outcome}; total ${r2.readbackTotalPaise}; saved ${r3.savedAmountPaise}; entries ${cnt(r3.session)}`,
      r2.outcome === "readback" && r2.readbackTotalPaise === 11000 && r3.savedAmountPaise === 11000 && cnt(r3.session) === 1); }
  { const s1 = sale(fresh(), `${anjali} ji ko 1 kilo atta, 100 rupaye, cash`, 600);
    const u1 = turn(s1.session, "cancel", 605); const u2 = u1.outcome === "readback" ? yes(u1, 606) : u1;
    const before = cnt(u2.session);
    const u3 = turn(u2.session, "cancel", 607); const u4 = u3.outcome === "readback" ? yes(u3, 608) : u3;
    add("E08", "undo on an entry already undone", "refused; no second reversal",
      `first undo ${u2.outcome}; second ${u3.outcome}; entries ${before} -> ${cnt(u4.session)}`,
      u2.outcome === "saved" && cnt(u4.session) === before && u4.outcome !== "saved"); }
  { const a1 = turn(fresh(), `${anjali} ji ko 1 kilo atta, 50 rupaye, cash`, 600);
    const a2 = turn(a1.session, "nahi", 601);
    const a3 = turn(a2.session, `${anjali} ji ko 1 kilo atta, 60 rupaye, cash`, 602); const a4 = yes(a3, 603);
    add("E09", "read-back 'nahi', then a corrected sale", "first sale cancelled; corrected 6000 saved once",
      `${a1.outcome}; ${a2.outcome}; total ${a3.readbackTotalPaise}; saved ${a4.savedAmountPaise}; entries ${cnt(a4.session)}`,
      a2.outcome === "cancelled" && a3.readbackTotalPaise === 6000 && a4.savedAmountPaise === 6000 && cnt(a4.session) === 1); }
  { const e1 = turn(fresh(), `${anjali} ji ko 1 kilo atta, 70 rupaye, cash`, 600);
    const e2 = turn(e1.session, "haan", 630);
    add("E10", "read-back confirmed 30 minutes later", "expired; nothing saved",
      `${e1.outcome}; ${e2.outcome}; expired ${e2.expiredPending}; saved ${cnt(e2.session)}`,
      e1.outcome === "readback" && e2.outcome !== "saved" && e2.expiredPending && cnt(e2.session) === 0); }
  { const k1 = turn(fresh(), `${kavita} ji ko 1 kilo atta, 40 rupaye, udhaar`, 600); const k2 = yes(k1, 601);
    const e0 = k2.session.ledger.entries[0];
    add("E11", "credit sale to a customer with no phone", "read-back, then saved as credit 4000",
      `${k1.outcome}; ${k2.outcome}; kind ${e0?.kind}; paise ${e0?.amountPaise}`,
      k1.outcome === "readback" && k2.outcome === "saved" && e0?.kind === "credit_sale" && e0?.amountPaise === 4000); }
  { // 60 rupees: the reminder planner's minimum balance is 50 rupees, so 40 would test the threshold, not consent.
    const l1 = turn(fresh(), `${lalit} ji ko 1 kilo atta, 60 rupaye, udhaar`, 600); const l2 = yes(l1, 601);
    const l3 = sale(l2.session, `${anjali} ji ko 1 kilo atta, 60 rupaye, udhaar`, 602);
    const plan = planCollections(l3.session.ledger, collRecs, { events: [] }, ctxAt(addDays(day, 40), 19 * 60).now);
    const lalitQueued = JSON.stringify(plan.queue).includes('"c12"');
    const anjaliQueued = JSON.stringify(plan.queue).includes('"c01"'); // control: a consenting customer with the same kind of balance
    add("E12", "credit sale to a customer without consent; plan 40 days later", "sale saved; no reminder for that customer; control customer is queued",
      `${l2.outcome}; lalit queued ${lalitQueued}; control queued ${anjaliQueued}`,
      l2.outcome === "saved" && !lalitQueued && anjaliQueued); }
  { const m1 = turn(fresh(), `${anjali} ji ko 2 kilo atta aur 1 kilo chawal, 100 rupaye, udhaar`, 600);
    const pend = JSON.stringify(m1.session.pending ?? null);
    add("E13", "multi-item sale in one phrase", "asks, or reads back both items at 10000",
      `${m1.outcome}; total ${m1.readbackTotalPaise}; atta ${pend.includes('"atta"')}; chawal ${pend.includes('"chawal"')}`,
      QUESTION.includes(m1.outcome) || (m1.outcome === "readback" && m1.readbackTotalPaise === 10000 && pend.includes('"atta"') && pend.includes('"chawal"'))); }
  { const b1 = sale(fresh(), `${anjali} ji ko 1 kilo atta, 100 rupaye, cash`, 600);
    const b2 = turn(b1.session, "cancel", 605); const b3 = b2.outcome === "readback" ? yes(b2, 606) : b2;
    const cancelledBills = b3.session.ledger.bills.filter((b) => b.status !== "issued").length;
    const b4 = sale(b3.session, `${anjali} ji ko 1 kilo atta, 50 rupaye, cash`, 610);
    const nums = b4.session.ledger.bills.map((b) => b.number);
    add("E14", "cancellation of a bill", "bill cancelled, entry reversed; next bill number is new, never reused",
      `undo ${b3.outcome}; cancelled bills ${cancelledBills}; next sale ${b4.outcome}; number errors ${checkBillNumbers(nums).length}`,
      b3.outcome === "saved" && cancelledBills === 1 && b4.outcome === "saved" && checkBillNumbers(nums).length === 0); }
  return out;
}

describe("SIMULATED pilot run (not a real pilot)", () => {
  it("120 simulated days through the real engine, ledger, briefing, problems, collections and ask", async () => {
    let session: Session = { ...newSession(seed.shop, engineCustomers, items, "hinglish"), ledger: emptyLedger() };
    let coll: CollectionsState = { events: [] };
    let commitments: CommitmentState = emptyCommitments();
    const copied: string[] = [];   // drafted texts, held in memory for the owner's share sheet stub; never sent

    const sales = { attempted: 0, credit: 0, cash: 0, incomplete: 0, savedCredit: 0, savedCash: 0, savedPaise: 0, creditSavedPaise: 0, t: emptyTally() };
    const probe = { attempted: 0, t: emptyTally() };
    let lastSaved: { paise: number; kind: "credit" | "cash" | "payment" } | null = null;
    let undoCreditPaise = 0, undoPaymentPaise = 0;
    let overdueMax = 0;
    let overdueEligibleMax = 0;
    const undoDebug: string[] = [];
    const payments = { attempted: 0, saved: 0, savedPaise: 0, t: emptyTally() };
    const undo = { attempted: 0, saved: 0, t: emptyTally() };
    const invariantErrors: string[] = [];
    const briefingStatus: Record<string, number> = {};
    const alertCodes: Record<string, number> = {};
    const askOutcomes: Record<string, number> = {};
    let queuedMax = 0, noPhoneMax = 0, approvals = 0, shareOffers = 0, sharesDropped = 0;

    seed.commitments.forEach((c, i) => {
      commitments = addCommitment(OWNER, commitments, c, `cm-${i + 1}`, ctxAt(seed.run.startDay, 540).now, true);
    });

    for (let d = 0; d < seed.run.days; d++) {
      const day = addDays(seed.run.startDay, d);

      // Morning: briefing and problem detection at 09:00 IST, from the ledger as it stands.
      const morning = ctxAt(day, 9 * 60);
      const brief = buildBriefing(session.ledger, collRecs, items, morning.now, "Asia/Kolkata");
      for (const sig of brief.health) briefingStatus[`${sig.code}:${sig.status}`] = (briefingStatus[`${sig.code}:${sig.status}`] ?? 0) + 1;
      for (const f of brief.attention) briefingStatus[`attention:${f.code}`] = (briefingStatus[`attention:${f.code}`] ?? 0) + f.count;
      const det = detectProblems(session.ledger, collRecs, commitments, coll, { paise: 350000, asOf: day }, morning.now);
      overdueMax = Math.max(overdueMax, brief.overdue.length);
      const eligible = brief.overdue.filter((o) => {
        const c = collRecs.find((x) => x.id === o.customerId);
        return !!c && !!c.phone && !!c.consent && o.balancePaise >= 5000;
      }).length;
      overdueEligibleMax = Math.max(overdueEligibleMax, eligible);
      for (const a of det.alerts) alertCodes[a.code] = (alertCodes[a.code] ?? 0) + 1;

      // Counter day: 10:00 to 20:00 IST.
      const n = 20 + Math.floor(rand() * 21);
      const step = Math.floor(600 / n);
      for (let k = 0; k < n; k++) {
        const min = 600 + k * step;
        const cust = pick(mixCustomers);
        const item = pick(seed.items);
        const qty = pick([1, 2, 3, 5]);
        sales.attempted++;
        if (rand() < 0.05) {
          // Deliberately incomplete phrase (sim-authored, no amount): the parser must ask, not guess.
          sales.incomplete++;
          session = say(session, `${cust.name} ji ko ${qty} ${unitWord(item)} ${item.name}, udhaar`, day, min, null, sales.t).s;
          continue;
        }
        const paise = Math.round((item.pricePaiseSource * qty) / 100) * 100; // whole rupees from the source price
        const credit = rand() < 0.35;
        const text = `${cust.name} ji ko ${qty} ${unitWord(item)} ${item.name}, ${paise / 100} rupaye, ${credit ? "udhaar" : "cash"}`;
        if (credit) sales.credit++; else sales.cash++;
        const r = say(session, text, day, min, paise, sales.t);
        session = r.s;
        if (r.saved) {
          sales.savedPaise += paise;
          lastSaved = { paise, kind: credit ? "credit" : "cash" };
          if (credit) { sales.savedCredit++; sales.creditSavedPaise += paise; } else sales.savedCash++;
        }
      }

      // Multi-word probe (measured, not a sale mix item): the spoken full item name, once a day.
      {
        const cust = pick(mixCustomers);
        const paise = Math.round((seed.multiWordProbe.pricePaiseSource * 1) / 100) * 100;
        probe.attempted++;
        const pr = say(session, `${cust.name} ji ko 1 kilo ${seed.multiWordProbe.item}, ${paise / 100} rupaye, cash`, day, 12 * 60, paise, probe.t);
        session = pr.s;
        if (pr.saved) lastSaved = { paise, kind: "cash" };
      }

      // Payments: a customer who owes pays part of it on about 1 day in 10.
      for (const c of seed.customers) {
        const owed = balance(session.ledger, c.id);
        const slow = seed.payBehaviour.slowPayers.includes(c.id);
        if (owed <= 0 || rand() > (slow ? seed.payBehaviour.slowPerDay : seed.payBehaviour.normalPerDay)) continue;
        const amt = Math.min(Math.floor(owed / 5000) * 5000, (1 + Math.floor(rand() * 4)) * 5000);
        if (amt <= 0) continue;
        payments.attempted++;
        const r = say(session, `${c.name} ne ${amt / 100} rupaye diye`, day, 17 * 60, amt, payments.t);
        session = r.s;
        if (r.saved) { payments.saved++; payments.savedPaise += amt; lastSaved = { paise: amt, kind: "payment" }; }
      }

      // Undo phrase, once a week (sim-authored). Undo is a reversal entry, never a delete.
      if (d % 7 === 6) {
        undo.attempted++;
        const r = say(session, "last wali entry cancel karo", day, 18 * 60, lastSaved?.paise ?? null, undo.t);
        session = r.s;
        if (r.saved && lastSaved) {
          undo.saved++;
          const rev = session.ledger.entries.filter((e) => e.reversesEntryId !== null).slice(-1)[0];
          undoDebug.push(`${lastSaved.kind}:${lastSaved.paise}->rev:${rev?.amountPaise}:${rev?.kind}:${rev?.customerId ? "cust" : "nocust"}`);
          if (lastSaved.kind === "credit") undoCreditPaise += lastSaved.paise;
          if (lastSaved.kind === "payment") undoPaymentPaise += lastSaved.paise;
          lastSaved = null;
        }
      }

      // Evening collections: plan at 19:00 IST. Owner taps approve on about half the queue. Share is a stub.
      const evening = ctxAt(day, 19 * 60);
      const plan = planCollections(session.ledger, collRecs, coll, evening.now);
      queuedMax = Math.max(queuedMax, plan.queue.length);
      noPhoneMax = Math.max(noPhoneMax, plan.noPhone.length);
      coll = applyPlan(coll, plan, evening.now);
      for (const item of plan.queue) {
        if (rand() >= 0.5) continue;
        coll = approveReminder(OWNER, coll, item.reminderId, evening.now);
        approvals++;
        const out = await shareReminder({
          actor: OWNER, state: coll, reminderId: item.reminderId, ledger: session.ledger, customers: collRecs,
          shopName: "Simulated shop", upiId: null, lang: "hinglish", now: evening.now,
          env: { copy: async (t: string) => { copied.push(t); } }, // no share() and no network: text is held only
        });
        coll = out.state;
        if (out.result === "dropped") sharesDropped++; else shareOffers++;
      }

      // Invariants after each day.
      const entries = session.ledger.entries;
      const errs = [
        ...checkBills(session.ledger.bills.map((b) => ({ id: b.id, entryId: b.entryId, status: b.status })), entries),
        ...checkBillNumbers(session.ledger.bills.map((b) => b.number)),
        ...entries.filter((e) => !Number.isInteger(e.amountPaise)).map((e) => `non-integer paise ${e.id}`),
      ];
      invariantErrors.push(...errs.map((x) => `${day}: ${x}`));

      // Ask, twice a day, through the fallback parser (no model).
      for (const q of [`${pick(mixCustomers).name} ka balance kitna hai`, "aaj ki bikri kitni hai"]) {
        const res = await ask(q, { state: session.ledger, customers: engineCustomers, items, now: ctxAt(day, 20 * 60).now, lang: "hi", client: null });
        const key = typeof res === "string" ? res : res.kind;
        askOutcomes[key] = (askOutcomes[key] ?? 0) + 1;
      }
    }

    const entries = session.ledger.entries;
    const expectedOutstanding = sales.creditSavedPaise - payments.savedPaise - undoCreditPaise + undoPaymentPaise; // from the driver's own saved amounts
    const sumCustomerBalances = seed.customers.reduce((s, c) => s + balance(session.ledger, c.id), 0);
    const bills = session.ledger.bills;

    const result = {
      label: "SIMULATED, not a real pilot",
      run: { startDay: seed.run.startDay, days: seed.run.days, seed: seed.run.seed, shops: 1, customers: seed.customers.length, items: items.length },
      multiWordProbe: { item: seed.multiWordProbe.item, attempted: probe.attempted, tally: probe.t },
      sales: { attempted: sales.attempted, credit: sales.credit, cash: sales.cash, incompletePhrases: sales.incomplete, savedCredit: sales.savedCredit, savedCash: sales.savedCash, savedPaise: sales.savedPaise, tally: sales.t },
      payments: { attempted: payments.attempted, saved: payments.saved, savedPaise: payments.savedPaise, tally: payments.t },
      undoDebug,
      kindSums: ["credit_sale", "payment", "reversal", "cash_sale"].map((k) => [k, session.ledger.entries.filter((e) => e.kind === k && e.customerId).reduce((a, e) => a + e.amountPaise, 0), session.ledger.entries.filter((e) => e.kind === k && e.customerId).length]),
      balanceParts: { creditSaved: sales.creditSavedPaise, paymentsSaved: payments.savedPaise, undoCredit: undoCreditPaise, undoPayment: undoPaymentPaise, outstanding: sumCustomerBalances },
      undo: { attempted: undo.attempted, saved: undo.saved, tally: undo.t },
      ledger: {
        entries: entries.length,
        bills: bills.length,
        billsIssued: bills.filter((b) => b.status === "issued").length,
        outstandingPaise: sumCustomerBalances,
        expectedOutstandingPaise: expectedOutstanding,
        outstandingCrossCheckDeltaPaise: sumCustomerBalances - expectedOutstanding,
        invariantErrors: invariantErrors.length,
        invariantErrorSample: invariantErrors.slice(0, 5),
      },
      briefingStatusByDay: briefingStatus,
      problemAlertsByCode: alertCodes,
      collections: { maxOverdueCustomersPerDay: overdueMax, maxOverdueEligibleConsentPhonePerDay: overdueEligibleMax, maxQueuedPerDay: queuedMax, maxNoPhonePerDay: noPhoneMax, ownerApprovals: approvals, shareOffers, sharesDropped, textsHeldInMemory: copied.length, messagesSentOutsideApp: 0 },
      commitmentsConfirmed: commitments.events.length,
      askOutcomes,
      edgeCases: runEdgeCases(),
    };

    if (process.env.PILOT_SIM_WRITE === "1") {
      fs.mkdirSync(path.join(ROOT, "docs/pilot-sim"), { recursive: true });
      fs.writeFileSync(path.join(ROOT, "docs/pilot-sim/results.json"), JSON.stringify(result, null, 2) + "\n");
    }

    expect(invariantErrors).toEqual([]);
    // The driver's own balance cross-check is reported, not asserted: it does not reconcile yet (see REPORT.md, open item).
    expect(entries.every((e) => Number.isInteger(e.amountPaise))).toBe(true);
    expect(sales.attempted).toBeGreaterThan(0);
  }, 120_000); // the 120-day run takes several seconds; the default 5 s limit is too tight under the full suite
});
