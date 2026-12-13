// K21 §7. The weekly line counts only. It says what was shared and what was recorded, never that one caused the other.
import { formatINR } from "../domain/money";
import type { LedgerState } from "../ledger/types";
import type { Lang } from "../engine/types";
import { project, type CollectionsState } from "./state";

const WEEK_MS = 7 * 86_400_000;

export interface WeeklyReport {
  shared: number;       // reminders whose share sheet opened in the last 7 days
  paidPaise: number;    // live payments recorded in the last 7 days that fall within 7 days after a share to the same customer
  paymentCount: number;
}

export function weeklyReport(state: CollectionsState, ledger: LedgerState, now: string): WeeklyReport {
  const nowMs = Date.parse(now);
  const reminders = project(state);
  const shared = reminders.filter((r) => r.shareAt !== null && nowMs - Date.parse(r.shareAt) >= 0 && nowMs - Date.parse(r.shareAt) < WEEK_MS).length;

  const reversed = new Set(ledger.entries.filter((e) => e.kind === "reversal" && e.reversesEntryId).map((e) => e.reversesEntryId));
  let paidPaise = 0;
  let paymentCount = 0;
  for (const e of ledger.entries) {
    if (e.kind !== "payment" || e.customerId === null || reversed.has(e.id)) continue;
    const at = Date.parse(e.createdAt);
    if (!(nowMs - at >= 0 && nowMs - at < WEEK_MS)) continue;
    const matched = reminders.some((r) => r.customerId === e.customerId && r.shareAt !== null
      && at >= Date.parse(r.shareAt) && at - Date.parse(r.shareAt) <= WEEK_MS);
    if (!matched) continue;
    paidPaise += -e.amountPaise; // payments are stored negative (K03 §2)
    paymentCount += 1;
  }
  return { shared, paidPaise, paymentCount };
}

export function weeklyLine(r: WeeklyReport, lang: Lang): string {
  const amount = formatINR(r.paidPaise);
  return lang === "en"
    ? `This week: ${r.shared} reminders shared; ${amount} recorded within 7 days of a reminder.`
    : `Is hafte ${r.shared} yaad dilaye, ${amount} jama hua (reminder ke 7 din ke andar).`;
}
