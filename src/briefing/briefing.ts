// K19 §1–§5. The morning briefing is a pure read of the ledger. It never writes, never calls a model, and takes
// the time from `now` at the edge. Amounts stay integer paise; formatting happens only in renderBriefing.
import { formatINR } from "../domain/money";
import { parseIsoDate } from "../config/tax";
import { balance } from "../ledger/ledger";
import type { Bill, LedgerState } from "../ledger/types";
import type { Customer, Item, Lang } from "../engine/types";
import { t, type ReplyKey } from "../engine/replies";
import { BRIEFING_CONFIG, type BriefingConfig } from "./config";

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 19_800_000;
const MAX_LINES = 6;

export type Status = "ok" | "watch" | "act";
export type FlagCode = "unconfirmed_pending" | "tax_not_set" | "bill_gap" | "sync_backlog";

export interface Flag { code: FlagCode; count: number }
export interface Signal { code: "collections" | "dues_age" | "concentration"; status: Status; valuePaise: number; basisPaise: number }

export interface Briefing {
  date: string;                       // YYYY-MM-DD, the IST day being summarised (yesterday)
  salesPaise: number;
  cashPaise: number;
  creditPaise: number;
  paymentsPaise: number;
  cashCollectedPaise: number;         // cash sales + payments on that day
  billCount: number;
  firstBillNumber: string | null;
  lastBillNumber: string | null;
  totalOutstandingPaise: number;
  topOwed: { customerId: string; balancePaise: number }[];
  overdue: { customerId: string; balancePaise: number; daysSincePayment: number }[];
  advanceHeld: { customerId: string; balancePaise: number }[];
  attention: Flag[];
  health: Signal[];
}

/** Things the ledger cannot see: the engine's dropped pending writes and the sync outbox (K05 S5, K09). */
export interface BriefingExtra {
  droppedPendingYesterday?: number;
  outboxStale?: number;
}

const msOf = (ymd: string): number => {
  const ms = parseIsoDate(ymd);
  if (ms === null) throw new RangeError(`bad date ${ymd}`);
  return ms;
};
export const addDays = (ymd: string, k: number): string => new Date(msOf(ymd) + k * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string): number => Math.round((msOf(to) - msOf(from)) / DAY_MS);

/** IST calendar day (YYYY-MM-DD) of an ISO timestamp or date (B2). */
export function istDay(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) throw new RangeError(`bad timestamp ${iso}`);
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

interface Totals { cash: number; credit: number; payments: number }

/** Net totals for entries written between two IST days (inclusive). A reversal counts where it was written (B3). */
function totalsBetween(state: LedgerState, from: string, to: string): Totals {
  const byId = new Map(state.entries.map((e) => [e.id, e]));
  const out: Totals = { cash: 0, credit: 0, payments: 0 };
  for (const e of state.entries) {
    const day = istDay(e.createdAt);
    if (day < from || day > to) continue;
    const kind = e.kind === "reversal" ? byId.get(e.reversesEntryId ?? "")?.kind : e.kind;
    if (kind === "cash_sale") out.cash += e.amountPaise;
    else if (kind === "credit_sale") out.credit += e.amountPaise;
    else if (kind === "payment") out.payments -= e.amountPaise; // payments are stored negative (K03 §2)
  }
  return out;
}

/** A share of the total, in integer arithmetic: above `watch` percent is watch, above `act` percent is act. */
function shareStatus(part: number, total: number, watch: number, act: number): Status {
  if (total === 0) return "ok";
  if (part * 100 > act * total) return "act";
  if (part * 100 > watch * total) return "watch";
  return "ok";
}

export function buildBriefing(
  state: LedgerState,
  customers: Pick<Customer, "id">[],
  items: Pick<Item, "name" | "taxRatePercent">[],
  now: string,
  tz: "Asia/Kolkata",
  config: BriefingConfig = BRIEFING_CONFIG,
  extra: BriefingExtra = {},
): Briefing {
  if (tz !== "Asia/Kolkata") throw new RangeError(`unsupported timezone ${tz}`);
  const today = istDay(now);
  const yesterday = addDays(today, -1);

  const day = totalsBetween(state, yesterday, yesterday);
  const sales = day.cash + day.credit;

  const dayBills: Bill[] = state.bills.filter((b) => istDay(b.createdAt) === yesterday);
  const itemRate = new Map(items.map((i) => [i.name, i.taxRatePercent]));
  let taxNotSet = 0;
  for (const b of dayBills) {
    for (const l of b.lines) {
      const rate = itemRate.has(l.itemName) ? itemRate.get(l.itemName) : l.taxRatePercent;
      if (rate === null || rate === undefined) taxNotSet += 1;
    }
  }

  // Last live payment and first live credit start per customer, for overdue and "days since payment".
  const reversed = new Set(state.entries.filter((e) => e.kind === "reversal" && e.reversesEntryId).map((e) => e.reversesEntryId));
  const lastPayment = new Map<string, string>();
  const firstStart = new Map<string, string>();
  for (const e of state.entries) {
    if (e.customerId === null || reversed.has(e.id)) continue;
    const d = istDay(e.createdAt);
    if (e.kind === "payment" && (lastPayment.get(e.customerId) ?? "") < d) lastPayment.set(e.customerId, d);
    if ((e.kind === "credit_sale" || e.kind === "opening_balance") && (firstStart.get(e.customerId) ?? "9999") > d) {
      firstStart.set(e.customerId, d);
    }
  }

  const rows = customers.map((c) => {
    const bal = balance(state, c.id);
    const ref = lastPayment.get(c.id) ?? firstStart.get(c.id) ?? null;
    return { customerId: c.id, bal, daysSincePayment: ref === null ? null : daysBetween(ref, today) };
  });
  const owing = rows.filter((r) => r.bal > 0).sort((a, b) => b.bal - a.bal || (a.customerId < b.customerId ? -1 : 1));
  const totalOutstanding = owing.reduce((s, r) => s + r.bal, 0);

  const overdue = owing
    .filter((r) => r.daysSincePayment !== null && r.daysSincePayment >= config.overdueAfterDays.value)
    .map((r) => ({ customerId: r.customerId, balancePaise: r.bal, daysSincePayment: r.daysSincePayment as number }));
  const overdueSum = overdue.reduce((s, r) => s + r.balancePaise, 0);

  const advanceHeld = rows
    .filter((r) => r.bal < 0)
    .sort((a, b) => a.bal - b.bal || (a.customerId < b.customerId ? -1 : 1))
    .map((r) => ({ customerId: r.customerId, balancePaise: r.bal }));

  // Health signals: each carries the integers behind it (§2a).
  const window = totalsBetween(state, addDays(today, 1 - config.collectionsWindowDays.value), today);
  const collected = window.payments;
  const given = window.credit;
  const collectionsStatus: Status = given === 0 || collected * 100 >= config.collectionsOkPercent.value * given
    ? "ok"
    : collected * 100 >= config.collectionsWatchPercent.value * given ? "watch" : "act";
  const topBal = owing[0]?.bal ?? 0;
  const health: Signal[] = [
    { code: "collections", status: collectionsStatus, valuePaise: collected, basisPaise: given },
    {
      code: "dues_age",
      status: shareStatus(overdueSum, totalOutstanding, config.overdueShareWatchPercent.value, config.overdueShareActPercent.value),
      valuePaise: overdueSum,
      basisPaise: totalOutstanding,
    },
    {
      code: "concentration",
      status: shareStatus(topBal, totalOutstanding, config.topShareWatchPercent.value, config.topShareActPercent.value),
      valuePaise: topBal,
      basisPaise: totalOutstanding,
    },
  ];

  // Attention flags: each is a counted rule. A flag appears only when its count is above zero (§4).
  let gaps = 0;
  const byFy = new Map<string, Set<number>>();
  for (const b of state.bills) {
    const m = /\/(\d+)$/.exec(b.number);
    if (!m) continue;
    const seen = byFy.get(b.fy) ?? new Set<number>();
    seen.add(Number(m[1]));
    byFy.set(b.fy, seen);
  }
  for (const seen of byFy.values()) gaps += Math.max(...seen) - seen.size;
  const attention: Flag[] = [];
  const add = (code: FlagCode, count: number) => { if (count > 0) attention.push({ code, count }); };
  add("unconfirmed_pending", extra.droppedPendingYesterday ?? 0);
  add("tax_not_set", taxNotSet);
  add("bill_gap", gaps);
  add("sync_backlog", extra.outboxStale ?? 0);

  return {
    date: yesterday,
    salesPaise: sales,
    cashPaise: day.cash,
    creditPaise: day.credit,
    paymentsPaise: day.payments,
    cashCollectedPaise: day.cash + day.payments,
    billCount: dayBills.length,
    firstBillNumber: dayBills[0]?.number ?? null,
    lastBillNumber: dayBills[dayBills.length - 1]?.number ?? null,
    totalOutstandingPaise: totalOutstanding,
    topOwed: owing.slice(0, 5).map((r) => ({ customerId: r.customerId, balancePaise: r.bal })),
    overdue,
    advanceHeld,
    attention,
    health,
  };
}

/** Up to 6 lines, in the spec's order (§5). Names are for the shopkeeper's own screen only. */
export function renderBriefing(b: Briefing, customers: Pick<Customer, "id" | "name">[], lang: Lang): string[] {
  const names = new Map(customers.map((c) => [c.id, c.name]));
  const money = (p: number) => formatINR(p);
  const lines: string[] = [];

  const noActivity = b.billCount === 0 && b.salesPaise === 0 && b.paymentsPaise === 0;
  lines.push(noActivity
    ? t(lang, "briefing_no_activity")
    : t(lang, "briefing_sales", { total: money(b.salesPaise), count: String(b.billCount) }));
  lines.push(t(lang, "briefing_collected", { total: money(b.paymentsPaise) }));
  lines.push(t(lang, "briefing_outstanding", { total: money(b.totalOutstandingPaise) }));
  if (b.topOwed.length > 0) {
    const list = b.topOwed.slice(0, 3)
      .map((x) => t(lang, "owed_item", { name: names.get(x.customerId) ?? "", balance: money(x.balancePaise) }))
      .join(", ");
    lines.push(t(lang, "briefing_top_owed", { list }));
  }
  lines.push(t(lang, "briefing_overdue", { days: String(BRIEFING_CONFIG.overdueAfterDays.value), count: String(b.overdue.length) }));
  if (b.attention.length > 0) {
    lines.push(b.attention.map((f) => t(lang, `briefing_flag_${f.code}` as ReplyKey, { count: String(f.count) })).join(" "));
  }
  return lines.slice(0, MAX_LINES);
}

/**
 * K19 §6. Accepts a model rephrase only when it keeps every number and stays within the line limit.
 * Anything else (no model, empty, changed number, too long) returns the deterministic text unchanged.
 */
export function guardRephrase(deterministic: string, candidate: string | null): string {
  if (candidate === null || candidate.trim() === "") return deterministic;
  if (candidate.split("\n").filter((l) => l.trim() !== "").length > MAX_LINES) return deterministic;
  const numbers = (s: string) => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((x) => x.replace(/,/g, "")).sort().join("|");
  return numbers(candidate) === numbers(deterministic) ? candidate : deterministic;
}
