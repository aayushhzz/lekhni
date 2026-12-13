// K21 §2, §5. The daily plan is a pure function of the ledger, the customers, the reminder log and `now`.
// It reads the ledger through the K19 briefing (the same overdue rule) and never writes it.
import { buildBriefing, istDay } from "../briefing/briefing";
import { BRIEFING_CONFIG, type BriefingConfig } from "../briefing/config";
import type { CustomerRecord } from "../shop/shop";
import type { LedgerState } from "../ledger/types";
import { COLLECTIONS_CONFIG, type CollectionsConfig } from "./config";
import { next, project, type CollectionsState, type Reminder } from "./state";

const DAY_MS = 86_400_000;

export interface PlanItem {
  reminderId: string;
  customerId: string;
  balancePaise: number;
  level: number;
  isNew: boolean;   // no reminder yet: applyPlan queues one
  wake: boolean;    // a snoozed reminder whose snooze has ended: applyPlan wakes it
}

export interface CollectionsPlan {
  date: string;                                              // IST day the plan is for
  queue: PlanItem[];                                         // capped at dailyCap, largest balance first
  more: number;                                              // eligible but past the cap ("aur N baaki")
  noPhone: { customerId: string; balancePaise: number }[];   // overdue, but no phone with consent: never queued
}

/**
 * Who to remind today. Each rule is checked on its own, in this order: deleted or not overdue or below the minimum;
 * do-not-remind; in flight (approved, shared and so on); snoozed and not yet due; gap since the last reminder;
 * monthly cap; no consent (listed, never queued).
 */
export function planCollections(
  ledger: LedgerState,
  customers: Pick<CustomerRecord, "id" | "name" | "phone" | "consent" | "deletedAt">[],
  collections: CollectionsState,
  now: string,
  config: CollectionsConfig = COLLECTIONS_CONFIG,
  briefingConfig: BriefingConfig = BRIEFING_CONFIG,
): CollectionsPlan {
  const nowMs = Date.parse(now);
  const date = istDay(now);
  const b = buildBriefing(ledger, customers, [], now, "Asia/Kolkata", briefingConfig);
  const reminders = project(collections);
  const items: PlanItem[] = [];
  const noPhone: { customerId: string; balancePaise: number }[] = [];

  for (const o of b.overdue) {
    const c = customers.find((x) => x.id === o.customerId);
    if (!c || c.deletedAt) continue;
    if (o.balancePaise < config.minPaise.value) continue;

    const mine = reminders.filter((r) => r.customerId === c.id);
    const latest: Reminder | undefined = mine[mine.length - 1];
    let existing: Reminder | undefined;
    let wake = false;
    if (latest) {
      if (latest.status === "do_not_remind") continue;
      if (latest.status === "queued") existing = latest;
      else if (latest.status === "snoozed") {
        if (nowMs < Date.parse(latest.snoozeUntil ?? now)) continue;
        existing = latest;
        wake = true;
      } else if (latest.status !== "skipped" && latest.status !== "closed") continue; // in flight
    }
    const ref = latest ? (latest.shareAt ?? latest.createdAt) : null;
    if (!existing && ref !== null && nowMs - Date.parse(ref) < config.minGapDays.value * DAY_MS) continue;
    const sharedLast30 = mine.filter((r) => r.shareAt !== null && nowMs - Date.parse(r.shareAt) < 30 * DAY_MS).length;
    if (sharedLast30 >= config.maxPerMonth.value) continue;
    if (!c.phone || !c.consent) {
      noPhone.push({ customerId: c.id, balancePaise: o.balancePaise });
      continue;
    }

    const level = existing ? existing.level
      : latest?.outcome === "no_response" ? Math.min(latest.level + 1, config.maxLevel.value) : 1;
    items.push({
      reminderId: existing ? existing.id : `rem-${date}-${c.id}-${mine.length + 1}`,
      customerId: c.id,
      balancePaise: o.balancePaise,
      level,
      isNew: !existing,
      wake,
    });
  }

  items.sort((a, b2) => b2.balancePaise - a.balancePaise || (a.customerId < b2.customerId ? -1 : 1));
  return {
    date,
    queue: items.slice(0, config.dailyCap.value),
    more: Math.max(0, items.length - config.dailyCap.value),
    noPhone,
  };
}

/**
 * Applies a plan to the reminder log: queues the new items, wakes the snoozed ones. Running it again on the same
 * plan adds nothing, because the queued reminders are then found as existing (no duplicates).
 */
export function applyPlan(collections: CollectionsState, plan: CollectionsPlan, now: string): CollectionsState {
  let s = collections;
  for (const it of plan.queue) {
    if (it.isNew) s = next(s, { type: "queue", reminderId: it.reminderId, customerId: it.customerId, level: it.level }, now);
    else if (it.wake) s = next(s, { type: "wake", reminderId: it.reminderId }, now);
  }
  return s;
}
