// K23 §2. Pure ContextPack builder: deterministic, no clock, no fetch, no model, zero PII in facts.
import { buildBriefing } from "../briefing/briefing";
import { BRIEFING_CONFIG, type BriefingConfig } from "../briefing/config";
import { planCollections } from "../collections/plan";
import type { CollectionsState } from "../collections/state";
import type { Customer, Item } from "../engine/types";
import type { LedgerState } from "../ledger/types";
import { commitmentsOf, type CommitmentState } from "../problems/commitments";
import { PROBLEM_CONFIG, type ProblemConfig } from "../problems/config";
import { detectProblems, type CashOnHand } from "../problems/detect";
import type { CustomerRecord } from "../shop/shop";
import type { ContextPack, Fact } from "./types";

export const MAX_PACK_FACTS = 40;

export interface PackInput {
  ledger: LedgerState;
  customers: readonly Customer[];
  customerRecords?: readonly CustomerRecord[];
  items: readonly Item[];
  commitments: CommitmentState;
  reminders: CollectionsState;
  cashOnHand: CashOnHand | null;
  now: string;
  briefingConfig?: BriefingConfig;
  problemConfig?: ProblemConfig;
}

const RANK: Record<Fact["kind"], number> = {
  cash_shortage: 1,
  overdue: 2,
  health_signal: 3,
  tax_not_set: 4,
  customer_pattern: 5,
  item_movement: 6,
  no_commitments: 7,
};

function factAmount(f: Fact): number {
  const v = f.values;
  for (const k of ["shortfallPaise", "balancePaise", "needPaise", "valuePaise", "revenuePaise", "count"]) {
    if (typeof v[k] === "number") return Math.abs(v[k] as number);
  }
  return 0;
}

/** Pure, deterministic context pack. Customer names/phones never enter `facts` (rule 7). */
export function buildContextPack(input: PackInput): ContextPack {
  const bCfg = input.briefingConfig ?? BRIEFING_CONFIG;
  const pCfg = input.problemConfig ?? PROBLEM_CONFIG;
  const customers = [...input.customers];
  const items = [...input.items];
  const briefing = buildBriefing(input.ledger, customers, items, input.now, "Asia/Kolkata", bCfg);
  const detection = detectProblems(input.ledger, customers, input.commitments, input.reminders, input.cashOnHand, input.now, pCfg, bCfg);
  const colRecords = [...(input.customerRecords ?? customers.map((c) => ({
    id: c.id, name: c.name, phone: null, consent: null, deletedAt: null,
  })))];
  const colPlan = planCollections(input.ledger, colRecords, input.reminders, input.now, undefined, bCfg);
  const queuedIds = new Set(colPlan.queue.map((q) => q.customerId));

  const subjectLabels: Record<string, string> = {};
  for (const c of input.customers) subjectLabels[c.id] = c.name;

  const facts: Fact[] = [];

  for (const alert of detection.alerts) {
    if (alert.code === "cash_shortage") {
      const hasPromises = alert.status === "short" && alert.promisesPaise > 0;
      facts.push({
        id: `cash:${alert.dueDate}`,
        kind: "cash_shortage",
        subject: alert.dueDate,
        values: alert.status === "short"
          ? {
              status: "short",
              dueDate: alert.dueDate,
              needPaise: alert.needPaise,
              havePaise: alert.havePaise,
              shortfallPaise: alert.shortfallPaise,
              cashOnHandPaise: alert.cashOnHandPaise,
              promisesPaise: alert.promisesPaise,
              coverCount: alert.cover.length,
            }
          : { status: "unknown", dueDate: alert.dueDate, needPaise: alert.needPaise },
        evidenceIds: alert.commitmentIds,
        dependsOnPromise: hasPromises,
      });
    } else if (alert.code === "overdue") {
      const eligible = queuedIds.has(alert.customerId);
      facts.push({
        id: `overdue:${alert.customerId}`,
        kind: "overdue",
        subject: alert.customerId,
        values: {
          balancePaise: alert.balancePaise,
          daysSincePayment: alert.daysSincePayment,
          eligible,
        },
        evidenceIds: [alert.customerId],
      });
    }
  }

  for (const sig of briefing.health) {
    if (sig.status === "ok") continue;
    facts.push({
      id: `health:${sig.code}`,
      kind: "health_signal",
      subject: sig.code,
      values: {
        status: sig.status,
        valuePaise: sig.valuePaise,
        basisPaise: sig.basisPaise,
        percent: sig.basisPaise > 0 ? Math.round((sig.valuePaise * 100) / sig.basisPaise) : 0,
      },
      evidenceIds: [sig.code],
    });
  }

  for (const flag of briefing.attention) {
    if (flag.code === "tax_not_set" && flag.count > 0) {
      facts.push({
        id: "flag:tax_not_set",
        kind: "tax_not_set",
        subject: "tax_not_set",
        values: { count: flag.count },
        evidenceIds: ["tax_not_set"],
      });
    }
  }

  const allCommitments = commitmentsOf(input.commitments);
  if (detection.hints.includes("no_commitments") && allCommitments.length > 0) {
    facts.push({
      id: "hint:no_commitments",
      kind: "no_commitments",
      subject: "commitments",
      values: { priorCount: allCommitments.length },
      evidenceIds: ["commitments"],
    });
  }

  facts.sort((a, b) => RANK[a.kind] - RANK[b.kind] || factAmount(b) - factAmount(a) || a.id.localeCompare(b.id));
  const droppedCount = Math.max(0, facts.length - MAX_PACK_FACTS);
  return {
    asOf: input.now,
    facts: facts.slice(0, MAX_PACK_FACTS),
    droppedCount,
    subjectLabels,
  };
}
