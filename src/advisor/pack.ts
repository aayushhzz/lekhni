// K23 §2. The context pack: facts computed by code from this shop's own data. Ids only, no names or phones (rule 7,
// L8). Names are kept in a separate lookup for the executor, after verification. Pure: no clock, no fetch, no model.
// Time comes in as `now`. Amounts stay integer paise (L1).
import { buildBriefing, istDay } from "../briefing/briefing";
import { BRIEFING_CONFIG, type BriefingConfig } from "../briefing/config";
import { planCollections } from "../collections/plan";
import type { CollectionsState } from "../collections/state";
import type { Item } from "../engine/types";
import type { LedgerState } from "../ledger/types";
import { commitmentsOf, type CommitmentState } from "../problems/commitments";
import { detectProblems, type CashOnHand } from "../problems/detect";
import type { CustomerRecord } from "../shop/shop";
import { ADVISOR_CONFIG, type AdvisorConfig } from "./config";

export type FactKind = "overdue" | "health" | "cash" | "tax" | "commitment";
/** K21 §2 eligibility, as the daily plan sees it: queued today, held back by consent, or held by another rule. */
export type ReminderState = "queue" | "no_phone" | "held";

export interface Fact {
  id: string;                          // stable: overdue:<customerId>, health:<code>, cash:<dueDate>, tax:unset, commitment:none_open
  kind: FactKind;
  subject: string;                     // a customer id, a YYYY-MM-DD date, or "" when there is none
  values: Record<string, number | string>;
  evidenceIds: string[];
  causalNote: boolean;                 // set by code only (V4). No fact sets it yet, so no causal claim passes.
  dependsOnPromise: boolean;           // the figure counts K21 promised money (V5 allows "ho sakta hai" only for these)
}

export interface ContextPack {
  asOf: string;                        // YYYY-MM-DD (IST) the facts are for
  facts: Fact[];                       // at most maxFacts, ranked by kind priority then amount
  dropped: number;                     // facts cut by the size cap
}

const PRIORITY: Record<FactKind, number> = { cash: 1, overdue: 2, health: 3, tax: 4, commitment: 5 };

const fact = (
  id: string, kind: FactKind, subject: string, values: Fact["values"], evidenceIds: string[], dependsOnPromise = false,
): Fact => ({ id, kind, subject, values, evidenceIds, causalNote: false, dependsOnPromise });

/** Executor-side only: customer id to name. Never serialised into the pack or sent to a model. */
export function nameLookup(customers: Pick<CustomerRecord, "id" | "name" | "deletedAt">[]): Map<string, string> {
  return new Map(customers.filter((c) => !c.deletedAt).map((c) => [c.id, c.name]));
}

export function buildContextPack(
  state: LedgerState,
  customers: Pick<CustomerRecord, "id" | "name" | "phone" | "consent" | "deletedAt">[],
  items: Pick<Item, "name" | "taxRatePercent">[],
  commitments: CommitmentState,
  collections: CollectionsState,
  cash: CashOnHand | null,
  now: string,
  config: AdvisorConfig = ADVISOR_CONFIG,
  briefingConfig: BriefingConfig = BRIEFING_CONFIG,
): ContextPack {
  const asOf = istDay(now);
  const live = customers.filter((c) => !c.deletedAt);
  const b = buildBriefing(state, live, items, now, "Asia/Kolkata", briefingConfig);
  const plan = planCollections(state, customers, collections, now, undefined, briefingConfig);
  const queued = new Set(plan.queue.map((q) => q.customerId));
  const noPhone = new Set(plan.noPhone.map((q) => q.customerId));
  const facts: Fact[] = [];

  // K19 overdue list, with the K21 eligibility the daily plan applies to each customer.
  for (const o of b.overdue) {
    const reminder: ReminderState = queued.has(o.customerId) ? "queue" : noPhone.has(o.customerId) ? "no_phone" : "held";
    facts.push(fact(`overdue:${o.customerId}`, "overdue", o.customerId, {
      balancePaise: o.balancePaise, daysSincePayment: o.daysSincePayment, reminder,
    }, [o.customerId]));
  }

  // K19 health signals, each with the integers behind it (§2a). The concentration fact names the top customer by id.
  for (const h of b.health) {
    const subject = h.code === "concentration" ? (b.topOwed[0]?.customerId ?? "") : "";
    facts.push(fact(`health:${h.code}`, "health", subject, {
      status: h.status, valuePaise: h.valuePaise, basisPaise: h.basisPaise,
    }, subject === "" ? [] : [subject]));
  }

  // K22 cash shortage alerts. A short figure counts K21 promises, so it is marked as promise-dependent (V5).
  for (const a of detectProblems(state, customers, commitments, collections, cash, now).alerts) {
    if (a.code !== "cash_shortage") continue;
    const values: Fact["values"] = a.status === "short"
      ? { status: "short", dueDate: a.dueDate, needPaise: a.needPaise, havePaise: a.havePaise, shortfallPaise: a.shortfallPaise }
      : { status: "unknown", dueDate: a.dueDate, needPaise: a.needPaise };
    facts.push(fact(`cash:${a.dueDate}`, "cash", a.dueDate, values, a.commitmentIds, a.status === "short"));
  }

  // L5: sold lines with no tax rate, counted only (no item name, no rate invented).
  const rate = new Map(items.map((i) => [i.name, i.taxRatePercent]));
  let unset = 0;
  for (const bill of state.bills) {
    if (bill.status !== "issued") continue;
    for (const line of bill.lines) {
      const r = rate.has(line.itemName) ? rate.get(line.itemName) : line.taxRatePercent;
      if (r === null || r === undefined) unset += 1;
    }
  }
  if (unset > 0) facts.push(fact("tax:unset", "tax", "", { count: unset }, []));

  // K22 §2: the owner has entered commitments before, and none is open now. The count of past ones is the only figure.
  const all = commitmentsOf(commitments);
  if (all.length > 0 && !all.some((c) => c.status === "open")) {
    facts.push(fact("commitment:none_open", "commitment", "", { priorCount: all.length }, []));
  }

  const amount = (f: Fact): number => {
    const v = f.values;
    return Number(v.balancePaise ?? v.shortfallPaise ?? v.needPaise ?? v.valuePaise ?? 0);
  };
  facts.sort((x, y) => PRIORITY[x.kind] - PRIORITY[y.kind] || amount(y) - amount(x) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  const kept = facts.slice(0, config.maxFacts.value);
  return { asOf, facts: kept, dropped: facts.length - kept.length };
}
