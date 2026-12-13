// K20 §2–§5. Runs one QueryPlan against the ledger. Reads only: it has no write path and never changes `state`.
// All figures are integer paise computed here; no model output reaches a number.
import { buildBriefing, istDay } from "../briefing/briefing";
import { BRIEFING_CONFIG } from "../briefing/config";
import { formatINR } from "../domain/money";
import { findItem, matchCustomers } from "../engine/resolve";
import type { Customer, Item, Lang } from "../engine/types";
import { balance } from "../ledger/ledger";
import type { Bill, LedgerState, StoredEntry } from "../ledger/types";
import type { QueryPlan } from "./plan";
import { inSpan, resolveRange, type RangeName } from "./range";
import { fill, T } from "./text";

export type Evidence = { entryId: string } | { billId: string };
export interface Row { label: string; customerId: string | null; paise: number }
export interface Answer {
  plan: QueryPlan;
  valuePaise: number | null;
  rows: Row[];
  asOf: string;
  lang: Lang;
  text: string;
  evidence: Evidence[];
}
export type ClarifyReason = "range" | "which_customer" | "no_khata" | "no_match";
export type Outcome =
  | { kind: "answer"; answer: Answer }
  | { kind: "clarify"; reason: ClarifyReason; text: string }
  | { kind: "unsupported"; text: string };

export interface Ctx {
  state: LedgerState;
  customers: Customer[];
  items: Item[];
  now: string;
  lang: Lang;
}

const SPOKEN_ROWS = 10;
const TOP_DEFAULT = 5;
const RANGE_KEY: Record<RangeName, keyof (typeof T)["en"]> = {
  today: "r_today",
  yesterday: "r_yesterday",
  this_week: "r_this_week",
  last_week: "r_last_week",
  this_month: "r_this_month",
  last_month: "r_last_month",
};

/** Entries that make up a customer's balance: the same rule as K03 balanceOf (cash sales never count). */
function counted(state: LedgerState, ids: Set<string>): StoredEntry[] {
  const cash = new Set(state.entries.filter((e) => e.kind === "cash_sale").map((e) => e.id));
  return state.entries.filter(
    (e) =>
      e.customerId !== null &&
      ids.has(e.customerId) &&
      e.kind !== "cash_sale" &&
      !(e.kind === "reversal" && e.reversesEntryId !== null && cash.has(e.reversesEntryId)),
  );
}

/** The kind an entry counts as: a reversal counts as the kind it reverses, where it was written (K19 §2). */
function kindOf(byId: Map<string, StoredEntry>, e: StoredEntry): string | undefined {
  if (e.kind !== "reversal") return e.kind;
  return byId.get(e.reversesEntryId ?? "")?.kind;
}

const dayOf = (e: { createdAt: string }) => istDay(e.createdAt);
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const ev = (entries: StoredEntry[]): Evidence[] => entries.map((e) => ({ entryId: e.id }));

/** Resolves a customer name (K05 §2, L4). One match only; more than one asks which; none says no khata. */
function pick(ctx: Ctx, name: string): { customer: Customer } | { outcome: Outcome } {
  const hits = matchCustomers(ctx.customers, name);
  const t = T[ctx.lang];
  if (hits.length === 0) return { outcome: { kind: "clarify", reason: "no_khata", text: t.no_khata } };
  if (hits.length > 1) {
    const options = hits
      .map((c, i) => `${i + 1}. ${c.name}${c.phoneLast4 ? ` (…${c.phoneLast4})` : c.lastVisit ? ` (${c.lastVisit})` : ""}`)
      .join("; ");
    return { outcome: { kind: "clarify", reason: "which_customer", text: fill(t.which, { options }) } };
  }
  return { customer: hits[0] };
}

/** Spoken rows: at most 10, then "and N more". The full list stays on screen. */
function rowsText(rows: Row[], lang: Lang): string {
  const t = T[lang];
  const spoken = rows.slice(0, SPOKEN_ROWS).map((r) => fill(t.owed_row, { name: r.label, amt: formatINR(r.paise) })).join(", ");
  return rows.length > SPOKEN_ROWS ? `${spoken}, ${fill(t.more, { n: rows.length - SPOKEN_ROWS })}` : spoken;
}

function answer(ctx: Ctx, plan: QueryPlan, valuePaise: number | null, rows: Row[], evidence: Evidence[], text: string): Outcome {
  return {
    kind: "answer",
    answer: { plan, valuePaise, rows, asOf: istDay(ctx.now), lang: ctx.lang, text, evidence },
  };
}

/** Runs a plan. Pure: the same ledger and `now` always give the same answer. */
export function execute(plan: QueryPlan, ctx: Ctx): Outcome {
  const { state, customers, items, lang } = ctx;
  const t = T[lang];
  const today = istDay(ctx.now);
  const spanOf = (r: RangeName) => resolveRange(r, today);
  const byId = new Map(state.entries.map((e) => [e.id, e] as const));
  const rangeWord = (r: RangeName) => t[RANGE_KEY[r]];

  switch (plan.q) {
    case "balance": {
      const r = pick(ctx, plan.customer);
      if ("outcome" in r) return r.outcome;
      const bal = balance(state, r.customer.id);
      const vars = { name: r.customer.name, amt: formatINR(Math.abs(bal)) };
      const text = bal > 0 ? fill(t.balance, vars) : bal < 0 ? fill(t.balance_advance, vars) : fill(t.balance_zero, vars);
      return answer(ctx, plan, bal, [], ev(counted(state, new Set([r.customer.id]))), text);
    }

    case "owed_list": {
      const owing = customers
        .map((c) => ({ c, bal: balance(state, c.id) }))
        .filter((x) => x.bal > 0)
        .sort((a, b) => b.bal - a.bal || (a.c.id < b.c.id ? -1 : 1));
      const total = sum(owing.map((x) => x.bal));
      const rows: Row[] = owing.slice(0, plan.limit ?? owing.length).map((x) => ({ label: x.c.name, customerId: x.c.id, paise: x.bal }));
      const evidence = ev(counted(state, new Set(owing.map((x) => x.c.id))));
      if (owing.length === 0) return answer(ctx, plan, 0, [], [], t.none_found);
      const text = `${fill(t.owed_total, { amt: formatINR(total), n: owing.length })} ${rowsText(rows, lang)}`;
      return answer(ctx, plan, total, rows, evidence, text);
    }

    case "overdue_list": {
      const brief = buildBriefing(state, customers, items, ctx.now, "Asia/Kolkata");
      const names = new Map(customers.map((c) => [c.id, c.name]));
      const rows: Row[] = brief.overdue.map((o) => ({ label: names.get(o.customerId) ?? "", customerId: o.customerId, paise: o.balancePaise }));
      const total = sum(rows.map((r) => r.paise));
      const evidence = ev(counted(state, new Set(brief.overdue.map((o) => o.customerId))));
      if (rows.length === 0) return answer(ctx, plan, 0, [], [], t.none_found);
      const text = fill(t.overdue, { n: rows.length, amt: formatINR(total), days: BRIEFING_CONFIG.overdueAfterDays.value });
      return answer(ctx, plan, total, rows, evidence, `${text} ${rowsText(rows, lang)}`);
    }

    case "sales_total": {
      const span = spanOf(plan.range);
      const want = plan.kind ?? "all";
      const sel = state.entries.filter((e) => {
        if (!inSpan(dayOf(e), span)) return false;
        const k = kindOf(byId, e);
        if (want === "cash") return k === "cash_sale";
        if (want === "credit") return k === "credit_sale";
        return k === "cash_sale" || k === "credit_sale";
      });
      const total = sum(sel.map((e) => e.amountPaise));
      const kindWord = want === "cash" ? t.k_cash : want === "credit" ? t.k_credit : t.k_all;
      const text = fill(t.sales, { range: rangeWord(plan.range), kind: kindWord, amt: formatINR(total) });
      return answer(ctx, plan, total, [], ev(sel), text);
    }

    case "payments_total": {
      const span = spanOf(plan.range);
      const sel = state.entries.filter((e) => inSpan(dayOf(e), span) && kindOf(byId, e) === "payment");
      // Payments are stored negative (K03 §2); the figure is shown positive.
      const total = -sum(sel.map((e) => e.amountPaise));
      return answer(ctx, plan, total, [], ev(sel), fill(t.payments, { range: rangeWord(plan.range), amt: formatINR(total) }));
    }

    case "customer_history": {
      const r = pick(ctx, plan.customer);
      if ("outcome" in r) return r.outcome;
      const span = plan.range ? spanOf(plan.range) : null;
      const sel = state.entries.filter((e) => e.customerId === r.customer.id && (span === null || inSpan(dayOf(e), span)));
      const total = sum(sel.map((e) => e.amountPaise));
      const rows: Row[] = sel
        .slice()
        .reverse()
        .slice(0, plan.limit ?? SPOKEN_ROWS)
        .map((e) => ({ label: dayOf(e), customerId: r.customer.id, paise: e.amountPaise }));
      const text = fill(t.history, { name: r.customer.name, amt: formatINR(total) });
      return answer(ctx, plan, total, rows, ev(sel), text);
    }

    case "top_customers": {
      const span = spanOf(plan.range);
      const payments = plan.by === "payments";
      const sign = payments ? -1 : 1;
      const sel = state.entries.filter((e) => {
        if (e.customerId === null || !inSpan(dayOf(e), span)) return false;
        const k = kindOf(byId, e);
        return payments ? k === "payment" : k === "cash_sale" || k === "credit_sale";
      });
      const per = new Map<string, number>();
      for (const e of sel) per.set(e.customerId as string, (per.get(e.customerId as string) ?? 0) + sign * e.amountPaise);
      const names = new Map(customers.map((c) => [c.id, c.name]));
      const ranked = [...per.entries()]
        .filter(([, p]) => p > 0)
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
      const rows: Row[] = ranked.slice(0, plan.limit ?? TOP_DEFAULT).map(([id, p]) => ({ label: names.get(id) ?? "", customerId: id, paise: p }));
      const total = sum([...per.values()]);
      const list = rows.map((r) => fill(t.owed_row, { name: r.label, amt: formatINR(r.paise) })).join(", ");
      return answer(ctx, plan, total, rows, ev(sel), fill(t.top, { range: rangeWord(plan.range), list }));
    }

    case "item_sales": {
      const item = findItem(items, plan.item);
      if (item === null) return { kind: "clarify", reason: "no_match", text: t.no_match };
      const span = spanOf(plan.range);
      const bills = state.bills.filter((b) => b.status === "issued" && inSpan(istDay(b.createdAt), span));
      let total = 0;
      const evidence: Evidence[] = [];
      for (const b of bills) {
        const lines = b.lines.filter((l) => l.itemName === item.name);
        if (lines.length === 0) continue;
        total += sum(lines.map((l) => l.linePaise));
        evidence.push({ billId: b.id });
      }
      const text = fill(t.item_sales, { item: item.name, range: rangeWord(plan.range), amt: formatINR(total) });
      return answer(ctx, plan, total, [], evidence, text);
    }

    case "bill_lookup": {
      const want = plan.number.toLowerCase();
      const b: Bill | undefined = state.bills.find((x) => x.number.toLowerCase() === want);
      if (b === undefined) return answer(ctx, plan, 0, [], [], t.bill_missing);
      if (b.status === "cancelled") return answer(ctx, plan, 0, [], [{ billId: b.id }], fill(t.bill_cancelled, { number: b.number }));
      return answer(ctx, plan, b.totalPaise, [], [{ billId: b.id }], fill(t.bill, { number: b.number, amt: formatINR(b.totalPaise) }));
    }
  }
}
