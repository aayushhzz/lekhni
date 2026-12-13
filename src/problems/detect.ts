// K22 §3. Pure problem detectors: rules only, no model, no clock, no fetch. Same input, same output. `now` comes in
// from the edge. A detector reads the ledger, commitments and reminders and changes none of them.
import { addDays, buildBriefing, istDay } from "../briefing/briefing";
import { BRIEFING_CONFIG, type BriefingConfig } from "../briefing/config";
import { parseIsoDate } from "../config/tax";
import { balance } from "../ledger/ledger";
import type { LedgerState } from "../ledger/types";
import { OPEN_STATUSES, project, type CollectionsState } from "../collections/state";
import { commitmentsOf, type CommitmentState } from "./commitments";
import { PROBLEM_CONFIG, type ProblemConfig } from "./config";

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string): number =>
  Math.round(((parseIsoDate(to) as number) - (parseIsoDate(from) as number)) / DAY_MS);

export type Severity = "watch" | "act";
export interface CoverItem { customerId: string; balancePaise: number }

export interface OverdueAlert {
  code: "overdue";
  id: string;                       // stable: overdue:<customerId>
  severity: Severity;
  customerId: string;
  balancePaise: number;
  daysSincePayment: number;
  action: "draft_reminder";         // opens the K21 draft; nothing is sent from here
}

interface ShortageBase {
  code: "cash_shortage";
  id: string;                       // stable: cash_shortage:<dueDate>
  severity: Severity;
  dueDate: string;                  // the D this alert is about
  needPaise: number;                // open commitments due on or before D
  commitmentIds: string[];
}
export interface ShortageShort extends ShortageBase {
  status: "short";
  cashOnHandPaise: number;
  cashAsOf: string;
  cashStale: boolean;               // cash figure older than staleDays: still counted, but flagged
  promisesPaise: number;            // K21 promises dated on or before D (weight 1.0, no forecast)
  promiseCustomerIds: string[];
  havePaise: number;                // cashOnHandPaise + promisesPaise
  shortfallPaise: number;           // needPaise - havePaise, always > 0 here
  cover: CoverItem[];               // overdue customers, largest first, until they cover the shortfall
}
export interface ShortageUnknown extends ShortageBase {
  status: "unknown";                // no cash figure entered: no shortfall number is shown
}
export type ShortageAlert = ShortageShort | ShortageUnknown;
export type Alert = OverdueAlert | ShortageAlert;
export type Hint = "no_commitments";
export interface CashOnHand { paise: number; asOf: string }   // owner-entered; asOf is YYYY-MM-DD (IST)
export interface Detection { alerts: Alert[]; hints: Hint[] }

const amountOf = (a: Alert): number => a.code === "overdue" ? a.balancePaise
  : a.status === "short" ? a.shortfallPaise : a.needPaise;

const sortAlerts = (alerts: Alert[]): Alert[] =>
  alerts.sort((a, b) => {
    const sev = (a.severity === "act" ? 0 : 1) - (b.severity === "act" ? 0 : 1);
    return sev || amountOf(b) - amountOf(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });

export function detectProblems(
  ledger: LedgerState,
  customers: { id: string; deletedAt?: string | null }[],
  commitments: CommitmentState,
  collections: CollectionsState,
  cash: CashOnHand | null,
  now: string,
  config: ProblemConfig = PROBLEM_CONFIG,
  briefingConfig: BriefingConfig = BRIEFING_CONFIG,
): Detection {
  const today = istDay(now);
  const live = customers.filter((c) => !c.deletedAt);
  const liveIds = new Set(live.map((c) => c.id));
  const b = buildBriefing(ledger, live, [], now, "Asia/Kolkata", briefingConfig);
  const reminders = project(collections);
  const alerts: Alert[] = [];

  // Overdue (§3a). A customer with an open K21 reminder is not raised again; no_response reopens them.
  const inFlight = new Set(reminders.filter((r) => r.status !== "no_response" && OPEN_STATUSES.includes(r.status)).map((r) => r.customerId));
  const actDays = briefingConfig.overdueAfterDays.value * config.overdueActMultiple.value;
  for (const o of b.overdue) {
    if (o.balancePaise <= 0 || inFlight.has(o.customerId)) continue;
    alerts.push({
      code: "overdue", id: `overdue:${o.customerId}`, severity: o.daysSincePayment >= actDays ? "act" : "watch",
      customerId: o.customerId, balancePaise: o.balancePaise, daysSincePayment: o.daysSincePayment, action: "draft_reminder",
    });
  }

  // Cash shortage (§3b). Needs owner-entered commitments; with none, the app asks for them and raises nothing.
  const open = commitmentsOf(commitments).filter((c) => c.status === "open");
  const hints: Hint[] = open.length === 0 ? ["no_commitments"] : [];
  if (open.length > 0) {
    const horizonEnd = addDays(today, config.horizonDays.value);
    const dueDays = [...new Set(open.map((c) => c.dueDate).filter((d) => d >= today && d <= horizonEnd))].sort();
    // Expected collections: only K21 promises with a promised date, at the customer's current balance. No forecast.
    const promises = reminders
      .filter((r) => r.status === "promised" && r.promisedOn !== null && liveIds.has(r.customerId))
      .map((r) => ({ customerId: r.customerId, promisedOn: r.promisedOn as string, paise: balance(ledger, r.customerId) }))
      .filter((p) => p.paise > 0);
    const promiseIds = new Set(promises.map((p) => p.customerId));
    const need = (d: string) => open.filter((c) => c.dueDate <= d);
    const sumOf = (xs: { paise?: number; amountPaise?: number }[]) => xs.reduce((s, x) => s + (x.paise ?? x.amountPaise ?? 0), 0);
    const severityFor = (d: string): Severity => daysBetween(today, d) <= config.actWithinDays.value ? "act" : "watch";

    if (cash === null) {
      const d = dueDays[0];
      if (d !== undefined) {
        const due = need(d);
        alerts.push({
          code: "cash_shortage", status: "unknown", id: `cash_shortage:${d}`, severity: severityFor(d), dueDate: d,
          needPaise: sumOf(due), commitmentIds: due.map((c) => c.id),
        });
      }
    } else {
      const cashStale = daysBetween(cash.asOf, today) > config.staleDays.value;
      for (const d of dueDays) {
        const due = need(d);
        const needPaise = sumOf(due);
        const dueProm = promises.filter((p) => p.promisedOn <= d);
        const promisesPaise = sumOf(dueProm.map((p) => ({ paise: p.paise })));
        const havePaise = cash.paise + promisesPaise;
        if (needPaise <= havePaise) continue;
        const shortfallPaise = needPaise - havePaise;
        const cover: CoverItem[] = [];
        let covered = 0;
        for (const o of b.overdue) {
          if (covered >= shortfallPaise) break;
          if (promiseIds.has(o.customerId)) continue;
          cover.push({ customerId: o.customerId, balancePaise: o.balancePaise });
          covered += o.balancePaise;
        }
        alerts.push({
          code: "cash_shortage", status: "short", id: `cash_shortage:${d}`, severity: severityFor(d), dueDate: d,
          needPaise, commitmentIds: due.map((c) => c.id), cashOnHandPaise: cash.paise, cashAsOf: cash.asOf, cashStale,
          promisesPaise, promiseCustomerIds: dueProm.map((p) => p.customerId), havePaise, shortfallPaise, cover,
        });
      }
    }
  }

  return { alerts: sortAlerts(alerts), hints };
}

/** The inputs an alert was built from. A dismissed alert returns only when this changes (balance, amount or date). */
export function fingerprint(a: Alert): string {
  if (a.code === "overdue") return `bal:${a.balancePaise}`;
  return a.status === "short"
    ? `need:${a.needPaise}|have:${a.havePaise}|due:${a.dueDate}`
    : `need:${a.needPaise}|due:${a.dueDate}`;
}

/** Drops dismissed alerts whose inputs have not changed, then shows the first `maxShown` and counts the rest. */
export function presentAlerts(
  alerts: Alert[], dismissed: Record<string, string>, maxShown: number = PROBLEM_CONFIG.maxShown.value,
): { shown: Alert[]; more: number } {
  const live = alerts.filter((a) => dismissed[a.id] !== fingerprint(a));
  return { shown: live.slice(0, maxShown), more: Math.max(0, live.length - maxShown) };
}
