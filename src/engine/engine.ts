// K05. The conversation engine: one utterance in, one reply and one possibly-changed session out.
// Pure: no clock, no randomness. Time and ids come in through Ctx (CLAUDE.md, working rules).
import { formatINR } from "../domain/money";
import { computeLine } from "../domain/tax";
import { perUnitBase, toBase, unitInfo } from "../domain/units";
import { appendEntry, balance, cancelBill, financialYearOf, issueBill, LedgerError, reverseEntry } from "../ledger/ledger";
import type { BillLine, LedgerState, StoredEntry } from "../ledger/types";
import { parse } from "../parser/parse";
import type { Command } from "../parser/types";
import { isApproval } from "./approval";
import { readBackText, totalOf } from "./readback";
import { detectLang, t } from "./replies";
import { findItem, matchCustomers, nameTokens, parseAmount, pickAnswer, solvePrice } from "./resolve";
import { TEN_MINUTES_MS, type Cont, type Ctx, type Customer, type Draft, type Item, type Outcome, type Pending, type PendingBody, type Session, type Shop, type Step, type Turn, type Write } from "./types";

type SaleCmd = Extract<Command, { intent: "sale" }>;
type PaymentCmd = Extract<Command, { intent: "payment" }>;

export function newSession(shop: Shop, customers: Customer[], items: Item[], lang: Session["lang"] = "hinglish"): Session {
  return { lang, shop, customers, items, ledger: { entries: [], bills: [] }, pending: null };
}

/** Pending kinds where a yes-word means "go ahead" (K05 §4). Other kinds keep their own answers. */
const APPROVABLE = new Set<Pending["kind"]>(["confirm", "new_customer", "new_item", "ask_unit"]);
/** Commands that can never be an answer to a sale question (amount or item). "cancel" parses as undo, so undo is not here. */
const NEW_COMMAND_INTENTS = new Set<Command["intent"]>(["payment", "query_balance", "query_daily_total", "query_owed_list"]);

/** An open question older than 10 minutes is expired: it is dropped and never saved (S5). */
const isExpired = (s: Session, ctx: Ctx): boolean => s.pending !== null && ctx.nowMs - s.pending.asOfMs > TEN_MINUTES_MS;

export function handle(prev: Session, utterance: string, ctx: Ctx): Turn {
  // The approval gate runs before the parser: "likh do" must not read "do" as the number 2 (K05 §4).
  // An expired question is not answered by a yes-word (S5), so the gate stays shut for it.
  const approval = !isExpired(prev, ctx) && prev.pending !== null && APPROVABLE.has(prev.pending.kind) && isApproval(utterance);
  const cmd: Command = approval ? { intent: "yes" } : parse(utterance);
  return handleCommand(prev, cmd, utterance, ctx);
}

/** The same turn for a command already chosen by the intent gate (query synonyms). Money still reads back here. */
export function handleCommand(prev: Session, cmd: Command, utterance: string, ctx: Ctx): Turn {
  if (isExpired(prev, ctx)) {
    // S5: the expired question is dropped, not saved. The shopkeeper is told what was not saved, and the new
    // utterance is handled as a fresh turn (K05 §1 step 1), so a sale said now is not lost.
    const next = handleCommand({ ...prev, pending: null }, cmd, utterance, ctx);
    return { ...next, reply: `${t(prev.lang, "expired", { prompt: prev.pending!.prompt })} ${next.reply}`, intent: cmd.intent, expiredPending: true };
  }
  // A complete new command is never an answer to an open amount or item question (pilot sim finding 3):
  // "Priya ne 200 rupaye diye" must not become a 200 credit sale for whoever the open sale was for.
  const newCommand = NEW_COMMAND_INTENTS.has(cmd.intent) && (prev.pending?.kind === "ask_amount" || prev.pending?.kind === "ask_item");
  const s0: Session = { ...prev, pending: newCommand ? null : prev.pending, lang: detectLang(utterance) ?? prev.lang };
  let step = s0.pending ? answerPending(s0, cmd, utterance, ctx) : fresh(s0, cmd, ctx);
  // Only a state transition to a new pending question restarts the 10-minute clock (S5).
  // Reprompts on unrelated/garbage input must NOT extend an expiring write forever.
  if (step.session.pending && step.session.pending !== prev.pending) {
    step = { ...step, session: { ...step.session, pending: { ...step.session.pending, asOfMs: ctx.nowMs } as Pending } };
  }
  return { ...step, intent: cmd.intent, expiredPending: false };
}

// ---------- helpers ----------

const stay = (s: Session, reply: string, outcome: Outcome): Step => ({
  session: s, reply, outcome, readbackTotalPaise: null, savedAmountPaise: null,
});

const prefix = (step: Step, text: string): Step => ({ ...step, reply: `${text} ${step.reply}` });

function ask(s: Session, body: PendingBody, prompt: string, ctx: Ctx, outcome: Outcome): Step {
  return { ...stay({ ...s, pending: { ...body, prompt, asOfMs: ctx.nowMs } as Pending }, prompt, outcome) };
}

function nameOf(customers: Customer[], id: string | null): string | null {
  return id === null ? null : customers.find((c) => c.id === id)?.name ?? null;
}

/** `inclusive`: the price is an MRP that already includes tax (K14 §2). Only the shop's own MRP uses it. */
function makeLine(itemName: string, qty: number, unit: string, qtyBase: number, perUnit: number, unitPrice: number, rate: number | null, inclusive = false): BillLine {
  const c = computeLine({ qtyBase, perUnitBase: perUnit, unitPricePaise: unitPrice, taxRatePercent: rate, intraState: true, priceIncludesTax: inclusive });
  return {
    itemName, qty, unit, qtyBase, perUnitBase: perUnit, unitPricePaise: unitPrice, taxRatePercent: rate,
    taxablePaise: c.taxablePaise, taxPaise: c.taxPaise, linePaise: c.linePaise,
    ...(inclusive ? { priceIncludesTax: true } : {}),
  };
}

/**
 * Builds a bill line whose exact integer total equals `amountPaise`.
 * Prefers an exact per-unit rate; when no whole-paise rate divides `qtyBase / perUnitBase`
 * (e.g. 1.5 kg for ₹92.50 = 9250 paise), prices the whole lot (`perUnitBase = qtyBase`, inclusive)
 * so the ledger keeps exact integer paise with zero silent rounding.
 */
function makeLineForTotal(itemName: string, qty: number, unit: string, qtyBase: number, perUnit: number, amountPaise: number, rate: number | null): BillLine {
  const p = solvePrice(amountPaise, qtyBase, perUnit, rate);
  if (p !== null) return makeLine(itemName, qty, unit, qtyBase, perUnit, p, rate, false);
  const label = itemName.includes(`(${qty} ${unit})`) ? itemName : `${itemName} (${qty} ${unit})`;
  return makeLine(label, 1, "pc", 1, 1, amountPaise, rate, true);
}

/** Most recent money entry that has not been reversed (undo and correction work on it). */
function lastLive(l: LedgerState): StoredEntry | null {
  const reversed = new Set(l.entries.flatMap((e) => (e.kind === "reversal" && e.reversesEntryId ? [e.reversesEntryId] : [])));
  for (let i = l.entries.length - 1; i >= 0; i--) {
    const e = l.entries[i];
    if ((e.kind === "credit_sale" || e.kind === "cash_sale" || e.kind === "payment") && !reversed.has(e.id)) return e;
  }
  return null;
}

/** Net sales for one calendar day (YYYY-MM-DD): new sales, less reversals of sales made that day. */
export function dailyNet(l: LedgerState, today: string): number {
  const byId = new Map(l.entries.map((e) => [e.id, e]));
  let sum = 0;
  for (const e of l.entries) {
    if ((e.kind === "credit_sale" || e.kind === "cash_sale") && e.createdAt.slice(0, 10) === today) {
      sum += e.amountPaise;
    } else if (e.kind === "reversal" && e.reversesEntryId) {
      const o = byId.get(e.reversesEntryId);
      if (o && (o.kind === "credit_sale" || o.kind === "cash_sale") && o.createdAt.slice(0, 10) === today) {
        sum += e.amountPaise;
      }
    }
  }
  return sum;
}

function pickList(lang: Session["lang"], customers: Customer[]): string {
  return customers
    .map((c, i) => t(lang, "pick_detail", { i: String(i + 1), name: c.name, visit: c.lastVisit ?? "-", phone: c.phoneLast4 ? `...${c.phoneLast4}` : "-" }))
    .join("; ");
}

// ---------- fresh utterance (nothing pending) ----------

function fresh(s: Session, cmd: Command, ctx: Ctx): Step {
  const lang = s.lang;
  switch (cmd.intent) {
    case "greeting":
      return stay(s, t(lang, "greeting"), "info");
    case "yes":
    case "no":
      return stay(s, t(lang, "nothing_pending"), "clarify");
    case "clarify":
      if (cmd.reason === "missing_item" && cmd.partial) {
        return ask(s, {
          kind: "ask_item",
          customer: cmd.partial.customer,
          credit: cmd.partial.credit,
          amountPaise: cmd.partial.amountPaise,
          low: cmd.partial.confidence === "low",
        }, t(lang, "clarify_missing_item"), ctx, "asked");
      }
      return stay(s, t(lang, ("clarify_" + cmd.reason) as "clarify_missing_item"), "clarify");
    case "unknown":
      return stay(s, t(lang, "unknown"), "clarify");
    case "query_daily_total":
      return stay(s, t(lang, "daily_total", { total: formatINR(dailyNet(s.ledger, ctx.now.slice(0, 10))) }), "info");
    case "query_owed_list": {
      const rows = s.customers
        .map((c) => ({ c, b: balance(s.ledger, c.id) }))
        .filter((r) => r.b > 0)
        .sort((x, y) => y.b - x.b);
      if (rows.length === 0) return stay(s, t(lang, "owed_none"), "info");
      const list = rows.map((r) => t(lang, "owed_item", { name: r.c.name, balance: formatINR(r.b) })).join("; ");
      return stay(s, t(lang, "owed_list", { list }), "info");
    }
    case "query_balance": {
      const found = matchCustomers(s.customers, cmd.customer);
      if (found.length === 0) return stay(s, t(lang, "customer_not_found", { name: cmd.customer }), "info");
      if (found.length > 1) return stay(s, t(lang, "ask_pick", { name: cmd.customer, n: String(found.length), list: pickList(lang, found) }), "ambiguous");
      const b = balance(s.ledger, found[0].id);
      if (b === 0) return stay(s, t(lang, "balance_zero", { name: found[0].name, balance: formatINR(0) }), "info");
      if (b < 0) return stay(s, t(lang, "balance_advance", { name: found[0].name, balance: formatINR(Math.abs(b)) }), "info");
      return stay(s, t(lang, "balance_info", { name: found[0].name, balance: formatINR(b) }), "info");
    }
    case "undo":
      return startUndo(s, ctx);
    case "correction":
      return startCorrectionSaved(s, cmd.amountPaise, ctx);
    case "payment":
      return startPayment(s, cmd, ctx);
    case "sale":
      return startSale(s, cmd, ctx);
  }
}

function startSale(s: Session, cmd: SaleCmd, ctx: Ctx): Step {
  const lang = s.lang;
  const part = cmd.items[0];
  if (!part || part.name === null) {
    if (cmd.customer !== null || cmd.amountPaise !== null || cmd.credit !== null) {
      return ask(s, {
        kind: "ask_item",
        customer: cmd.customer,
        credit: cmd.credit,
        amountPaise: cmd.amountPaise,
        low: cmd.confidence === "low",
      }, t(lang, "clarify_missing_item"), ctx, "asked");
    }
    return stay(s, t(lang, "clarify_missing_item"), "clarify");
  }
  if (cmd.credit === true && cmd.customer === null) return stay(s, t(lang, "ask_credit_customer"), "clarify");
  const draft: Draft = {
    customerId: null,
    customerName: cmd.customer,
    credit: cmd.credit === true,
    itemName: part.name,
    qty: part.qty,
    unit: part.unit,
    amountPaise: cmd.amountPaise,
    low: cmd.confidence === "low",
    replaces: null,
  };
  if (cmd.customer === null) return runSale(s, draft, ctx); // C1: cash sale, no customer
  if (cmd.credit === null) return ask(s, { kind: "ask_credit", draft }, t(lang, "ask_credit"), ctx, "asked");
  return resolveCustomer(s, cmd.customer, { kind: "sale", draft }, draft.credit, ctx);
}

function startPayment(s: Session, cmd: PaymentCmd, ctx: Ctx): Step {
  const lang = s.lang;
  if (cmd.customer === null) return stay(s, t(lang, "clarify_unclear_customer"), "clarify");
  if (cmd.amountPaise === null) return stay(s, t(lang, "clarify_ambiguous_amount"), "clarify");
  const cont: Cont = {
    kind: "payment", customerId: null, customerName: cmd.customer, amountPaise: cmd.amountPaise,
    low: cmd.confidence === "low", replaces: null,
  };
  return resolveCustomer(s, cmd.customer, cont, false, ctx);
}

/** C1–C5: one match continues; several asks (never merges); none asks to open a khata or save the name. */
function resolveCustomer(s: Session, name: string, cont: Cont, credit: boolean, ctx: Ctx): Step {
  const lang = s.lang;
  if (nameTokens(name).length === 0) return stay(s, t(lang, "clarify_unclear_customer"), "clarify");
  const found = matchCustomers(s.customers, name);
  if (found.length === 1) return continueCont(s, withCustomer(cont, found[0].id, s.customers), ctx);
  if (found.length > 1) {
    const body: PendingBody = { kind: "pick_customer", candidates: found.map((c) => c.id), cont };
    return ask(s, body, t(lang, "ask_pick", { name, n: String(found.length), list: pickList(lang, found) }), ctx, "ambiguous");
  }
  // C4: a payment or credit needs an open khata. C5: a cash sale asks before saving a new name.
  if (cont.kind === "payment" || credit) {
    return ask(s, { kind: "new_customer", name, cont, onNo: "cancel" }, t(lang, "ask_new_customer", { name }), ctx, "asked");
  }
  return ask(s, { kind: "new_customer", name, cont, onNo: "cash" }, t(lang, "ask_save_name", { name }), ctx, "asked");
}

function withCustomer(cont: Cont, id: string, customers: Customer[]): Cont {
  const name = nameOf(customers, id);
  return cont.kind === "sale"
    ? { kind: "sale", draft: { ...cont.draft, customerId: id, customerName: name } }
    : { ...cont, customerId: id, customerName: name };
}

function continueCont(s: Session, cont: Cont, ctx: Ctx): Step {
  if (cont.kind === "sale") return runSale({ ...s, pending: null }, cont.draft, ctx);
  return confirmStep({ ...s, pending: null }, {
    kind: "payment", customerId: cont.customerId!, customerName: cont.customerName ?? "", amountPaise: cont.amountPaise,
    replaces: cont.replaces, low: cont.low,
  }, ctx);
}

/** Items, quantity, unit and price for a sale draft. Asks one question at a time, then proposes the write. */
function runSale(s: Session, d: Draft, ctx: Ctx): Step {
  const lang = s.lang;
  const item = findItem(s.items, d.itemName);
  if (!item) {
    if (d.unit === null) return stay(s, t(lang, "unit_unknown", { item: d.itemName }), "clarify");
    return ask(s, { kind: "new_item", draft: d }, t(lang, "ask_new_item", { item: d.itemName }), ctx, "asked");
  }
  if (d.qty === null) return stay(s, t(lang, "ask_qty", { item: item.name }), "clarify");
  if (d.unit === null) return ask(s, { kind: "ask_unit", draft: d, usual: item.unit }, t(lang, "ask_unit", { item: item.name, usual: item.unit }), ctx, "asked");
  const info = unitInfo(d.unit);
  const itemInfo = unitInfo(item.unit);
  if (!info || !itemInfo || info.base !== itemInfo.base) return stay(s, t(lang, "unit_mismatch", { item: item.name }), "clarify");
  const conv = toBase(d.qty, d.unit);
  const per = perUnitBase(d.unit);
  if (!conv || per === null || conv.qtyBase <= 0) return stay(s, t(lang, "qty_invalid"), "clarify");
  if (d.credit && d.customerId === null) return stay(s, t(lang, "ask_credit_customer"), "clarify");

  const rate = item.taxRatePercent;
  let line: BillLine;
  if (d.amountPaise !== null) {
    line = makeLineForTotal(item.name, d.qty, d.unit, conv.qtyBase, per, d.amountPaise, rate);
  } else if (item.defaultPaise !== null && d.unit === item.unit) {
    // The shop's MRP is tax-inclusive, so the line total is MRP × qty and tax is backed out of it (K14 §2).
    line = makeLine(item.name, d.qty, d.unit, conv.qtyBase, per, item.defaultPaise, rate, true);
  } else {
    return ask(s, { kind: "ask_amount", draft: d }, t(lang, "ask_amount", { qty: String(d.qty), unit: d.unit, item: item.name }), ctx, "asked");
  }
  return confirmStep({ ...s, pending: null }, {
    kind: "sale", customerId: d.customerId, customerName: d.customerName, credit: d.credit,
    lines: [line], totalPaise: line.linePaise, replaces: d.replaces, low: d.low,
  }, ctx);
}

function startUndo(s: Session, ctx: Ctx): Step {
  const e = lastLive(s.ledger);
  if (!e) return stay(s, t(s.lang, "undo_none"), "clarify");
  const label = e.kind === "credit_sale" ? "credit" : e.kind === "cash_sale" ? "cash" : "payment";
  return confirmStep(s, {
    kind: "undo", entryId: e.id, billId: e.billId, customerName: nameOf(s.customers, e.customerId),
    amountPaise: Math.abs(e.amountPaise), label, low: false,
  }, ctx);
}

/** "nahi, 110 rupaye" after a saved entry: a reversal plus a new write, saved together after yes (K05 §5). */
function startCorrectionSaved(s: Session, amount: number | null, ctx: Ctx): Step {
  const lang = s.lang;
  const e = lastLive(s.ledger);
  if (!e) return stay(s, t(lang, "correction_nothing"), "clarify");
  if (amount === null) return stay(s, t(lang, "clarify_ambiguous_amount"), "clarify");
  if (e.kind === "payment") {
    if (e.customerId === null) return stay(s, t(lang, "correction_nothing"), "clarify");
    return continueCont(s, {
      kind: "payment", customerId: e.customerId, customerName: nameOf(s.customers, e.customerId), amountPaise: amount,
      low: false, replaces: { entryId: e.id },
    }, ctx);
  }
  const bill = s.ledger.bills.find((b) => b.entryId === e.id);
  if (!bill || bill.lines.length !== 1) return stay(s, t(lang, "correction_multi"), "clarify");
  const l = bill.lines[0];
  const line = makeLineForTotal(l.itemName, l.qty, l.unit, l.qtyBase, l.perUnitBase, amount, l.taxRatePercent);
  return confirmStep(s, {
    kind: "sale", customerId: bill.customerId, customerName: nameOf(s.customers, bill.customerId),
    credit: e.kind === "credit_sale", lines: [line], totalPaise: line.linePaise, replaces: { billId: bill.id }, low: false,
  }, ctx);
}

/** Read-back: proposes the write and waits for yes (L3). Nothing is saved here. */
function confirmStep(s: Session, w: Write, ctx: Ctx): Step {
  const custId = w.kind === "sale" ? (w.credit ? w.customerId : null) : w.kind === "payment" ? w.customerId : null;
  const bal = custId !== null ? balance(s.ledger, custId) : null;
  const prompt = readBackText(s.lang, w, bal, w.low, s.shop.taxStatus);
  return {
    session: { ...s, pending: { kind: "confirm", write: w, prompt, asOfMs: ctx.nowMs } },
    reply: prompt,
    outcome: "readback",
    readbackTotalPaise: totalOf(w),
    savedAmountPaise: null,
  };
}

// ---------- answer to a pending question ----------

function answerPending(s: Session, cmd: Command, text: string, ctx: Ctx): Step {
  const p = s.pending!;
  const lang = s.lang;
  const yes = cmd.intent === "yes";
  const no = cmd.intent === "no";
  const explicitCancel = /^\s*(?:cancel|chhodo|chodo|rehne do|mat karo)(?:\s+karo?)?\s*$/i.test(text);
  const isCancel = no || explicitCancel;
  const reprompt = (): Step => stay(s, t(lang, "reprompt", { prompt: p.prompt }), "asked");
  const cancel = (): Step => stay({ ...s, pending: null }, t(lang, "cancelled"), "cancelled");
  const clear = { ...s, pending: null };

  switch (p.kind) {
    case "confirm": {
      if (yes) return saveStep(clear, p.write, ctx);
      if (isCancel) return stay(clear, t(lang, "discarded"), "cancelled");
      if (cmd.intent === "correction" && cmd.amountPaise !== null) return amend(s, p.write, cmd.amountPaise, p.prompt, ctx);
      return reprompt();
    }
    case "ask_credit": {
      if (isCancel) return cancel();
      const credit = /udhaar|udhar|baaki|credit|उधार|बाकी/i.test(text) ? true : /cash|नकद|कैश/i.test(text) ? false : null;
      if (credit === null) return reprompt();
      const draft = { ...p.draft, credit };
      return resolveCustomer(clear, draft.customerName ?? "", { kind: "sale", draft }, credit, ctx);
    }
    case "pick_customer": {
      if (isCancel) return cancel();
      const id = pickAnswer(s.customers, p.candidates, text);
      if (id === null) return reprompt();
      return continueCont(clear, withCustomer(p.cont, id, s.customers), ctx);
    }
    case "new_customer": {
      if (yes) {
        const c: Customer = { id: ctx.newId(), name: p.name, phoneLast4: null, lastVisit: null };
        const s2: Session = { ...clear, customers: [...s.customers, c] };
        return prefix(continueCont(s2, withCustomer(p.cont, c.id, s2.customers), ctx), t(lang, "customer_opened", { name: p.name }));
      }
      if (explicitCancel) return cancel();
      if (no) {
        // C5 "no": the sale goes ahead as cash without saving the name.
        if (p.onNo === "cash" && p.cont.kind === "sale") {
          return continueCont(clear, { kind: "sale", draft: { ...p.cont.draft, customerId: null, customerName: null, credit: false } }, ctx);
        }
        return cancel();
      }
      return reprompt();
    }
    case "new_item": {
      if (yes && p.draft.unit !== null) {
        const item: Item = { name: p.draft.itemName, aliases: [], unit: p.draft.unit, taxRatePercent: null, defaultPaise: null };
        const s2: Session = { ...clear, items: [...s.items, item] };
        return prefix(runSale(s2, p.draft, ctx), t(lang, "item_added", { item: item.name }));
      }
      // K17 §4.1: a tap on a similar item picks it from the shop's table; nothing is added.
      const picked = s.items.find((it) => it.name.toLowerCase() === text.trim().toLowerCase());
      if (picked) return runSale(clear, { ...p.draft, itemName: picked.name }, ctx);
      if (isCancel) return cancel();
      return reprompt();
    }
    case "ask_unit": {
      if (isCancel) return cancel();
      if (yes) return runSale(clear, { ...p.draft, unit: p.usual }, ctx);
      const usualBase = unitInfo(p.usual)?.base;
      const found = text.toLowerCase().split(/\s+/).map((w) => unitInfo(w.replace(/[.,]/g, ""))).find((x) => x !== null);
      if (!found || found.base !== usualBase) return reprompt();
      return runSale(clear, { ...p.draft, unit: found.canonical }, ctx);
    }
    case "ask_amount": {
      if (isCancel) return cancel();
      const amt = parseAmount(text);
      if (amt === null) return reprompt();
      return runSale(clear, { ...p.draft, amountPaise: amt }, ctx);
    }
    case "ask_item": {
      if (isCancel) return cancel();
      const sub = parse(text);
      if (sub.intent === "sale" && sub.items[0]?.name) {
        const hasExplicitCreditOrCash = /\b(udhaar|udhar|baaki|credit|cash|nakad)\b|उधार|बाकी|नकद|कैश/i.test(text);
        return startSale(clear, {
          ...sub,
          customer: sub.customer ?? p.customer,
          credit: hasExplicitCreditOrCash ? sub.credit : (p.credit ?? sub.credit),
          amountPaise: sub.amountPaise ?? p.amountPaise,
          confidence: sub.confidence === "low" || p.low ? "low" : "high",
        }, ctx);
      }
      const q = text.trim().toLowerCase();
      const item = s.items.find((it) => it.name.toLowerCase() === q || it.aliases.some((a) => a.toLowerCase() === q));
      if (item) {
        return startSale(clear, {
          intent: "sale",
          customer: p.customer,
          credit: p.credit,
          amountPaise: p.amountPaise,
          items: [{ name: item.name, qty: 1, unit: item.unit }],
          confidence: p.low ? "low" : "high",
        }, ctx);
      }
      return reprompt();
    }
  }
}

/** "nahi, 110 rupaye" while a write is waiting: the amount is replaced and read back again (K05 §5). */
function amend(s: Session, w: Write, amount: number, prompt: string, ctx: Ctx): Step {
  const lang = s.lang;
  if (!Number.isSafeInteger(amount) || amount <= 0) return stay(s, t(lang, "clarify_ambiguous_amount"), "asked");
  if (w.kind === "payment") return confirmStep({ ...s, pending: null }, { ...w, amountPaise: amount, low: false }, ctx);
  if (w.kind === "undo") return stay(s, t(lang, "reprompt", { prompt }), "asked");
  if (w.lines.length !== 1) return stay(s, t(lang, "correction_multi"), "asked");
  const l = w.lines[0];
  const line = makeLineForTotal(l.itemName, l.qty, l.unit, l.qtyBase, l.perUnitBase, amount, l.taxRatePercent);
  return confirmStep({ ...s, pending: null }, { ...w, lines: [line], totalPaise: line.linePaise, low: false }, ctx);
}

// ---------- save (the only place state changes) ----------

/** Saves one write in one checked step (K03 §4). A ledger refusal leaves the session unchanged. */
function saveStep(s: Session, w: Write, ctx: Ctx): Step {
  const lang = s.lang;
  try {
    let ledger = s.ledger;
    let number: string | null = null;
    if (w.kind === "sale") {
      if (w.replaces) {
        ledger = cancelBill(ledger, { billId: w.replaces.billId, reversalId: ctx.newId(), reason: "correction", createdAt: ctx.now, confirmedByUser: true });
      }
      ledger = issueBill(ledger, {
        shopId: s.shop.id, billId: ctx.newId(), entryId: ctx.newId(), prefix: s.shop.prefix,
        fy: financialYearOf(ctx.now), kind: w.credit ? "credit" : "cash", customerId: w.customerId,
        lines: w.lines, totalPaise: w.totalPaise, createdAt: ctx.now, confirmedByUser: true,
      });
      number = ledger.bills[ledger.bills.length - 1].number;
    } else if (w.kind === "payment") {
      if (w.replaces) ledger = reverseEntry(ledger, { reversalId: ctx.newId(), entryId: w.replaces.entryId, createdAt: ctx.now, confirmedByUser: true });
      ledger = appendEntry(ledger, {
        id: ctx.newId(), shopId: s.shop.id, customerId: w.customerId, kind: "payment", amountPaise: -w.amountPaise,
        reversesEntryId: null, confirmedByUser: true, billId: null, createdAt: ctx.now, source: "text", note: null,
      });
    } else {
      ledger = w.billId !== null
        ? cancelBill(ledger, { billId: w.billId, reversalId: ctx.newId(), reason: "undo by shopkeeper", createdAt: ctx.now, confirmedByUser: true })
        : reverseEntry(ledger, { reversalId: ctx.newId(), entryId: w.entryId, createdAt: ctx.now, confirmedByUser: true });
    }

    const saved = { ...s, ledger, pending: null };
    const last = ledger.entries[ledger.entries.length - 1];
    const total = formatINR(totalOf(w));
    let reply: string;
    if (w.kind === "sale" && w.credit && w.customerId !== null) {
      reply = t(lang, "saved_credit", { number: number ?? "", total, name: w.customerName ?? "", balance: formatINR(balance(ledger, w.customerId)) });
    } else if (w.kind === "sale") {
      reply = t(lang, "saved_cash", { number: number ?? "", total });
    } else if (w.kind === "payment") {
      reply = t(lang, "saved_payment", { total, name: w.customerName, balance: formatINR(balance(ledger, w.customerId)) });
    } else {
      reply = t(lang, "saved_undo");
    }
    return { session: saved, reply, outcome: "saved", readbackTotalPaise: totalOf(w), savedAmountPaise: Math.abs(last.amountPaise) };
  } catch (e) {
    if (e instanceof LedgerError) return stay({ ...s, pending: null }, t(lang, "refused"), "refused");
    throw e;
  }
}
