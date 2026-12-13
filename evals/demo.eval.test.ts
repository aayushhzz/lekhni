// `npm run eval` — K22 §6 demo flow: one scripted run over a seeded ledger, in order, with a fixed `now`.
// No model, no network: the ask uses the fallback parser and the share sheet is a stub.
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ask } from "../src/ask/ask";
import { buildBriefing } from "../src/briefing/briefing";
import { planCollections, applyPlan } from "../src/collections/plan";
import { approveReminder, shareReminder } from "../src/collections/share";
import { project, type CollectionsState } from "../src/collections/state";
import type { Actor } from "../src/auth/writes";
import { formatINR } from "../src/domain/money";
import { balance, appendEntry, emptyLedger } from "../src/ledger/ledger";
import type { LedgerState, StoredEntry } from "../src/ledger/types";
import { handle, newSession } from "../src/engine/engine";
import type { Ctx, Customer, Item, Session, Shop } from "../src/engine/types";
import { addCommitment, emptyCommitments, type CommitmentState } from "../src/problems/commitments";
import { detectProblems, presentAlerts } from "../src/problems/detect";
import { renderAlert } from "../src/problems/render";

interface DemoFile {
  now: string;
  shop: { name: string; upiId: string };
  customers: { id: string; name: string; phone: string | null; consent: boolean }[];
  entries: { customerId: string | null; kind: StoredEntry["kind"]; amountPaise: number; createdAt: string }[];
  commitments: { label: string; amountPaise: number; dueDate: string }[];
  cashOnHand: { paise: number; asOf: string };
  briefing: { yesterday: string; salesPaise: number; collectedPaise: number };
  ask: { utterance: string; customerName: string; balancePaise: number };
  record: { utterance: string; confirm: string; customerId: string; readbackPaise: number };
  expect: { alerts: string[]; shortfallPaise: number; coverIds: string[]; queueIds: string[]; noPhoneIds: string[] };
}

const demo: DemoFile = JSON.parse(fs.readFileSync(path.join(__dirname, "scenarios/demo/demo.json"), "utf8"));
const shopFile = JSON.parse(fs.readFileSync(path.join(__dirname, "scenarios/conversation/shop.json"), "utf8")) as { shop: Shop; items: Item[] };
const results: { id: string; passed: boolean }[] = [];
const NO_COLL: CollectionsState = { events: [] };
const OWNER = { memberId: "m1", shopId: "s1", role: "owner" } as Actor;

const customersRec = demo.customers.map((c) => ({
  id: c.id, name: c.name, phone: c.phone,
  consent: c.consent ? { at: "2026-11-01T10:00:00+05:30", recordedBy: "m1" } : null,
  deletedAt: null,
}));
const engineCustomers: Customer[] = demo.customers.map((c) => ({
  id: c.id, name: c.name, phoneLast4: c.phone ? c.phone.slice(-4) : null, lastVisit: null,
}));
const items: Item[] = [{ name: "Atta", aliases: [], unit: "kg", taxRatePercent: 0, defaultPaise: null }];

let ledger: LedgerState = demo.entries.reduce((s, e, i) => appendEntry(s, {
  id: `demo-${i}`, shopId: shopFile.shop.id, customerId: e.customerId, kind: e.kind,
  amountPaise: e.kind === "payment" ? -e.amountPaise : e.amountPaise,
  reversesEntryId: null, confirmedByUser: true, billId: null, createdAt: e.createdAt, source: "text", note: null,
}), emptyLedger());
let session: Session = { ...newSession(shopFile.shop, engineCustomers, items, "hinglish"), ledger };

describe("K22 demo flow", () => {
  it("1. morning briefing: yesterday's sales and the outstanding total", () => {
    const b = buildBriefing(ledger, customersRec, [], demo.now, "Asia/Kolkata");
    expect(b.date).toBe(demo.briefing.yesterday);
    expect(b.salesPaise).toBe(demo.briefing.salesPaise);
    expect(b.totalOutstandingPaise).toBe(360000);
    results.push({ id: "1-briefing", passed: true });
  });

  it("2. ask: the largest debtor, with the amount", async () => {
    const r = await ask(demo.ask.utterance, { state: ledger, customers: engineCustomers, items, now: demo.now, lang: "hinglish", client: null });
    expect(r.kind).toBe("answer");
    const text = JSON.stringify(r);
    expect(text).toContain(demo.ask.customerName);
    expect(text).toContain(String(demo.ask.balancePaise));
    results.push({ id: "2-ask", passed: true });
  });

  it("3. record: read-back, then yes, then the ledger and balance update", () => {
    const ctx1: Ctx = { now: demo.now, nowMs: Date.parse(demo.now), newId: () => "demo-rec-1" };
    const t1 = handle(session, demo.record.utterance, ctx1);
    expect(t1.outcome).toBe("readback");
    expect(t1.readbackTotalPaise).toBe(demo.record.readbackPaise);
    const ctx2: Ctx = { ...ctx1, newId: () => "demo-rec-2" };
    const t2 = handle(t1.session, demo.record.confirm, ctx2);
    expect(t2.outcome).toBe("saved");
    expect(t2.session.ledger.entries.length).toBe(ledger.entries.length + 1);
    expect(balance(t2.session.ledger, demo.record.customerId)).toBe(demo.record.readbackPaise);
    session = t2.session;
    ledger = t2.session.ledger;
    results.push({ id: "3-record", passed: true });
  });

  it("4. detect: overdue customers and the cash shortage, with its arithmetic", () => {
    let commits: CommitmentState = emptyCommitments();
    demo.commitments.forEach((c, i) => {
      commits = addCommitment(OWNER, commits, c, `demo-c-${i}`, demo.now, true);
    });
    const d = detectProblems(ledger, customersRec, commits, NO_COLL, { paise: demo.cashOnHand.paise, asOf: demo.cashOnHand.asOf }, demo.now);
    expect([...d.alerts.map((a) => a.id)].sort()).toEqual([...demo.expect.alerts].sort());
    const short = d.alerts.find((a) => a.code === "cash_shortage");
    expect(short).toMatchObject({ status: "short", shortfallPaise: demo.expect.shortfallPaise });
    if (short?.code === "cash_shortage" && short.status === "short") {
      expect(short.cover.map((c) => c.customerId)).toEqual(demo.expect.coverIds);
      expect(renderAlert(short, new Map(demo.customers.map((c) => [c.id, c.name])), "hinglish")).toContain(formatINR(demo.expect.shortfallPaise));
    }
    expect(presentAlerts(d.alerts, {}).shown).toHaveLength(3);
    results.push({ id: "4-detect", passed: true });
  });

  it("5. act: a reminder is drafted and approved; sharing hands it to the share sheet; the ledger is unchanged", async () => {
    const plan = planCollections(ledger, customersRec, NO_COLL, demo.now);
    expect(plan.queue.map((q) => q.customerId)).toEqual(demo.expect.queueIds);
    expect(plan.noPhone.map((q) => q.customerId)).toEqual(demo.expect.noPhoneIds);
    let coll = applyPlan(NO_COLL, plan, demo.now);
    const rid = project(coll)[0].id;
    coll = approveReminder(OWNER, coll, rid, demo.now);
    const entriesBefore = ledger.entries.length;
    const balBefore = balance(ledger, demo.expect.queueIds[0]);
    const out = await shareReminder({
      actor: OWNER, state: coll, reminderId: rid, ledger, customers: customersRec, shopName: demo.shop.name,
      upiId: demo.shop.upiId, lang: "hinglish", now: demo.now, env: { share: async () => {}, copy: async () => {} },
    });
    expect(out.result).toBe("shared");
    expect(out.text).toContain(formatINR(balBefore));
    expect(out.text).toMatch(/upi:\/\//);
    expect(project(out.state)[0].status).toBe("shared");
    expect(ledger.entries.length).toBe(entriesBefore);
    expect(balance(ledger, demo.expect.queueIds[0])).toBe(balBefore);
    results.push({ id: "5-act", passed: true });
  });
});

afterAll(() => {
  const passed = results.filter((r) => r.passed).length;
  console.log(`\nEVAL ${passed}/5 demo steps passed (K22 §6, no model, no network)`);
});
