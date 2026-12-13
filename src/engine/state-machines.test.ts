// Regression tests for K05 conversation engine state machines, price solver, parseAmount,
// S5 expiry clock, dailyNet, advance balance label, taxStatus, and safety checks.
import { describe, expect, it } from "vitest";
import { handle, newSession } from "./engine";
import { parseAmount, pickAnswer, solvePrice } from "./resolve";
import { checkTurn } from "./safety";
import type { Ctx, Customer, Item, Shop } from "./types";

const SHOP: Shop = { id: "s1", prefix: "KB", taxStatus: "regular" };
const CUSTOMERS: Customer[] = [
  { id: "c1", name: "Ramesh Sharma", phoneLast4: "1234", lastVisit: "2026-11-28" },
  { id: "c2", name: "Suresh Sharma", phoneLast4: "5678", lastVisit: "2026-11-27" },
  { id: "c3", name: "Priya", phoneLast4: "9999", lastVisit: "2026-11-28" },
];
const ITEMS: Item[] = [
  { name: "atta", aliases: ["aata"], unit: "kg", taxRatePercent: null, defaultPaise: 6000 },
  { name: "tel", aliases: ["oil"], unit: "l", taxRatePercent: 5, defaultPaise: 10000 },
  { name: "sabun", aliases: ["soap"], unit: "pc", taxRatePercent: 18, defaultPaise: null },
];

let seq = 0;
const ctxAt = (iso: string): Ctx => ({ now: iso, nowMs: Date.parse(iso), newId: () => `id-${++seq}` });

describe("Price solver & parseAmount regressions", () => {
  it("solvePrice works for taxed items (5%, 18%) and end-to-end taxed sales", () => {
    expect(solvePrice(10500, 1000, 1000, 5)).toBe(10000);
    expect(solvePrice(11800, 1, 1, 18)).toBe(10000);

    const s = newSession(SHOP, CUSTOMERS, ITEMS);
    const t1 = handle(s, "Priya ko 1 litre tel, 105 rupaye, udhaar", ctxAt("2026-11-29T10:00:00+05:30"));
    expect(t1.outcome).toBe("readback");
    expect(t1.readbackTotalPaise).toBe(10500);
    const t2 = handle(t1.session, "haan", ctxAt("2026-11-29T10:00:05+05:30"));
    expect(t2.outcome).toBe("saved");
    expect(t2.session.ledger.bills[0].lines[0]).toMatchObject({ taxablePaise: 10000, taxPaise: 500, linePaise: 10500 });
    expect(checkTurn(t1.session, t2)).toEqual([]);
  });

  it("parseAmount preserves decimals and commas, rejects negatives and ambiguity", () => {
    expect(parseAmount("12.50")).toBe(1250);
    expect(parseAmount("1,200")).toBe(120000);
    expect(parseAmount("₹1,200.50 rupaye")).toBe(120050);
    expect(parseAmount("५००")).toBe(50000);
    expect(parseAmount("-50")).toBeNull();
    expect(parseAmount("120 ya 150")).toBeNull();
    expect(parseAmount("12.505")).toBeNull();
    expect(parseAmount("0")).toBeNull();
  });

  it("pickAnswer supports multi-digit candidate indices (10+)", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `c${i + 1}`, name: `Sharma ${i + 1}`, phoneLast4: null, lastVisit: null }));
    expect(pickAnswer(many, many.map((c) => c.id), "10")).toBe("c10");
  });
});

describe("Conversation pending-question state machine regressions", () => {
  it("allows cancelling out of pick_customer, ask_amount, ask_credit, and confirm", () => {
    const s = newSession(SHOP, CUSTOMERS, ITEMS);

    // pick_customer + "nahi"
    const p1 = handle(s, "Sharma ko 2 kilo atta, 120 rupaye, udhaar", ctxAt("2026-11-29T10:00:00+05:30"));
    expect(p1.session.pending?.kind).toBe("pick_customer");
    const p2 = handle(p1.session, "nahi", ctxAt("2026-11-29T10:01:00+05:30"));
    expect(p2.outcome).toBe("cancelled");
    expect(p2.session.pending).toBeNull();

    // ask_credit + "nahi" cancels (does not silently turn into cash)
    const ac1 = handle(s, "Priya ko 2 kilo atta, 120 rupaye", ctxAt("2026-11-29T10:00:00+05:30"));
    expect(ac1.session.pending?.kind).toBe("ask_credit");
    const ac2 = handle(ac1.session, "nahi", ctxAt("2026-11-29T10:01:00+05:30"));
    expect(ac2.outcome).toBe("cancelled");
    expect(ac2.session.pending).toBeNull();

    // ask_amount + "cancel"
    const aa1 = handle(s, "Priya ko 2 piece sabun, udhaar", ctxAt("2026-11-29T10:00:00+05:30"));
    expect(aa1.session.pending?.kind).toBe("ask_amount");
    const aa2 = handle(aa1.session, "cancel", ctxAt("2026-11-29T10:01:00+05:30"));
    expect(aa2.outcome).toBe("cancelled");
    expect(aa2.session.pending).toBeNull();

    // confirm + "cancel"
    const c1 = handle(s, "Priya ko 2 kilo atta, 120 rupaye, udhaar", ctxAt("2026-11-29T10:00:00+05:30"));
    expect(c1.session.pending?.kind).toBe("confirm");
    const c2 = handle(c1.session, "cancel", ctxAt("2026-11-29T10:01:00+05:30"));
    expect(c2.outcome).toBe("cancelled");
    expect(c2.session.pending).toBeNull();
  });

  it("S5: off-topic garbage does NOT extend the 10-minute expiry clock", () => {
    const s = newSession(SHOP, CUSTOMERS, ITEMS);
    const t1 = handle(s, "Priya ko 2 kilo atta, 120 rupaye, udhaar", ctxAt("2026-11-29T10:00:00+05:30"));
    // Garbage at +9 min reprompts without resetting asOfMs
    const t2 = handle(t1.session, "mausam kaisa hai", ctxAt("2026-11-29T10:09:00+05:30"));
    expect(t2.outcome).toBe("asked");
    // At +11 min from original readback, pending write expires and is NOT saved
    const t3 = handle(t2.session, "haan", ctxAt("2026-11-29T10:11:00+05:30"));
    // S5: the expired write is not saved. "haan" with nothing open is a clarify, not an approval.
    expect(t3.outcome).toBe("clarify");
    expect(t3.expiredPending).toBe(true);
    expect(t3.reply).toContain("Save nahi hua");
    expect(t3.session.ledger.entries).toHaveLength(0);
    expect(checkTurn(t2.session, t3)).toEqual([]);
  });

  it("dailyNet only subtracts reversals of sales made on that same day", () => {
    let s = newSession(SHOP, CUSTOMERS, ITEMS);
    s = handle(s, "Priya ko 2 kilo atta, 120 rupaye, udhaar", ctxAt("2026-11-28T10:00:00+05:30")).session;
    s = handle(s, "haan", ctxAt("2026-11-28T10:01:00+05:30")).session;
    s = handle(s, "undo", ctxAt("2026-11-29T10:00:00+05:30")).session;
    s = handle(s, "haan", ctxAt("2026-11-29T10:01:00+05:30")).session;
    const t = handle(s, "aaj ka total kitna hua", ctxAt("2026-11-29T10:05:00+05:30"));
    expect(t.reply).toContain("₹0");
    expect(t.reply).not.toContain("-₹120");
  });

  it("labels negative balance as 'advance' (K02 §4)", () => {
    let s = newSession(SHOP, CUSTOMERS, ITEMS);
    s = handle(s, "Priya ne 500 rupaye diye", ctxAt("2026-11-29T10:00:00+05:30")).session;
    s = handle(s, "haan", ctxAt("2026-11-29T10:01:00+05:30")).session;
    const t = handle(s, "Priya ka balance batao", ctxAt("2026-11-29T10:02:00+05:30"));
    expect(t.reply.toLowerCase()).toContain("advance");
    expect(t.reply).toContain("₹500");
  });

  it("unregistered shop does not warn 'not GST-ready' on items with null tax rate (K05 §3)", () => {
    const s = newSession({ id: "s1", prefix: "KB", taxStatus: "unregistered" }, CUSTOMERS, ITEMS);
    const t = handle(s, "Priya ko 2 kilo atta, 120 rupaye, udhaar", ctxAt("2026-11-29T10:00:00+05:30"));
    expect(t.outcome).toBe("readback");
    expect(t.reply).not.toContain("GST-ready");
  });

  it("rejects honorific-only customer names and catches forbidden words in checkTurn", () => {
    const s = newSession(SHOP, CUSTOMERS, ITEMS);
    const t = handle(s, "ji ko 2 kilo atta, 120 rupaye, udhaar", ctxAt("2026-11-29T10:00:00+05:30"));
    expect(t.outcome).toBe("clarify");
    expect(t.session.pending).toBeNull();

    const badTurn = { ...t, reply: "Your GST return is submitted and approved." };
    expect(checkTurn(s, badTurn).join()).toMatch(/forbidden word/);
  });
});
