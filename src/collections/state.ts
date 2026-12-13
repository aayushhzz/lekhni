// K21 §3. Reminder state machine. The state is an append-only event log; each reminder's status is replayed from it.
// `next` is pure: it returns a new log, or throws and leaves the old one as it was. Time comes in as `now`.
import { COLLECTIONS_CONFIG } from "./config";

export type RStatus =
  | "queued" | "approved" | "shared" | "promised" | "paid_claimed" | "no_response"
  | "closed" | "skipped" | "snoozed" | "do_not_remind";

export type EventType =
  | "queue" | "approve" | "share" | "skip" | "snooze" | "wake" | "do_not_remind"
  | "promise" | "paid_claim" | "no_response" | "close";

export interface REvent {
  type: EventType;
  reminderId: string;
  at: string;              // ISO-8601, stamped by `next` from `now`
  customerId?: string;     // queue only
  level?: number;          // queue only
  until?: string;          // snooze only: ISO-8601, after `now`
  reason?: string;         // close: required; promise/paid_claim: the shopkeeper's note
  promisedOn?: string;     // promise only, optional: YYYY-MM-DD (IST) the customer said they would pay by (K22 §3b)
}

export interface CollectionsState {
  events: REvent[];
}

export interface Reminder {
  id: string;
  customerId: string;
  level: number;
  status: RStatus;
  createdAt: string;
  shareAt: string | null;
  snoozeUntil: string | null;
  outcome: "promised" | "paid_claimed" | "no_response" | null;
  closeReason: string | null;
  promisedOn: string | null;
}

export const OPEN_STATUSES: RStatus[] = ["queued", "approved", "shared", "promised", "paid_claimed", "no_response", "snoozed", "do_not_remind"];

// Legal transitions. Anything not listed throws.
const NEXT: Partial<Record<RStatus, Partial<Record<EventType, RStatus>>>> = {
  queued: { approve: "approved", skip: "skipped", snooze: "snoozed", do_not_remind: "do_not_remind" },
  approved: { share: "shared", close: "closed", do_not_remind: "do_not_remind" },
  shared: { promise: "promised", paid_claim: "paid_claimed", no_response: "no_response", do_not_remind: "do_not_remind", close: "closed" },
  promised: { close: "closed", do_not_remind: "do_not_remind" },
  paid_claimed: { close: "closed", do_not_remind: "do_not_remind" },
  no_response: { close: "closed", do_not_remind: "do_not_remind" },
  snoozed: { wake: "queued", do_not_remind: "do_not_remind", close: "closed" },
  do_not_remind: { close: "closed" },
};

const OUTCOME: Partial<Record<EventType, Reminder["outcome"]>> = {
  promise: "promised", paid_claim: "paid_claimed", no_response: "no_response",
};

/** Replays the log into one record per reminder, in the order the reminders were queued. */
export function project(state: CollectionsState): Reminder[] {
  const byId = new Map<string, Reminder>();
  for (const e of state.events) {
    if (e.type === "queue") {
      byId.set(e.reminderId, {
        id: e.reminderId, customerId: e.customerId ?? "", level: e.level ?? 1, status: "queued",
        createdAt: e.at, shareAt: null, snoozeUntil: null, outcome: null, closeReason: null, promisedOn: null,
      });
      continue;
    }
    const r = byId.get(e.reminderId);
    if (!r) continue;
    const status = NEXT[r.status]?.[e.type];
    if (status === undefined) continue;
    byId.set(r.id, {
      ...r,
      status,
      shareAt: e.type === "share" ? e.at : r.shareAt,
      snoozeUntil: e.type === "snooze" ? (e.until ?? null) : e.type === "wake" ? null : r.snoozeUntil,
      outcome: OUTCOME[e.type] ?? r.outcome,
      closeReason: e.type === "close" ? (e.reason ?? null) : r.closeReason,
      promisedOn: e.type === "promise" ? (e.promisedOn ?? null) : r.promisedOn,
    });
  }
  return [...byId.values()];
}

/** The reminders of one customer, oldest first. */
export function remindersOf(state: CollectionsState, customerId: string): Reminder[] {
  return project(state).filter((r) => r.customerId === customerId);
}

/**
 * Appends one event if it is legal. Throws RangeError for an illegal transition, an unknown reminder, a second open
 * reminder for one customer, a snooze without a later time, a wake before the snooze ends, or a close without a reason.
 */
export function next(state: CollectionsState, ev: Omit<REvent, "at">, now: string): CollectionsState {
  if (!Number.isFinite(Date.parse(now))) throw new RangeError("now must be an ISO-8601 time");
  const reminders = project(state);
  if (ev.type === "queue") {
    if (reminders.some((r) => r.id === ev.reminderId)) throw new RangeError(`reminder ${ev.reminderId} already exists`);
    if (!ev.customerId) throw new RangeError("queue needs a customer");
    if (reminders.some((r) => r.customerId === ev.customerId && OPEN_STATUSES.includes(r.status))) {
      throw new RangeError("customer already has an open reminder");
    }
    return { events: [...state.events, { ...ev, at: now }] };
  }
  const r = reminders.find((x) => x.id === ev.reminderId);
  if (!r) throw new RangeError(`reminder ${ev.reminderId} not found`);
  if (!NEXT[r.status]?.[ev.type]) throw new RangeError(`cannot ${ev.type} a reminder that is ${r.status}`);
  if (ev.type === "snooze" && (!ev.until || Date.parse(ev.until) <= Date.parse(now))) {
    throw new RangeError("snooze needs a time after now");
  }
  if (ev.type === "wake" && (r.snoozeUntil === null || Date.parse(now) < Date.parse(r.snoozeUntil))) {
    throw new RangeError("snooze has not ended");
  }
  if (ev.type === "close" && !ev.reason?.trim()) throw new RangeError("close needs a reason");
  return { events: [...state.events, { ...ev, at: now }] };
}

/**
 * K21 §3 time rule: a shared reminder with no answer after `followUpDays` becomes no_response, then closed.
 * A customer then re-enters the queue on the normal gap rules, one tone level up (see plan.ts).
 */
export function sweepNoResponse(state: CollectionsState, now: string, days = COLLECTIONS_CONFIG.followUpDays.value): CollectionsState {
  let s = state;
  for (const r of project(state)) {
    if (r.status !== "shared" || r.shareAt === null) continue;
    if (Date.parse(now) - Date.parse(r.shareAt) < days * 86_400_000) continue;
    s = next(s, { type: "no_response", reminderId: r.id }, now);
    s = next(s, { type: "close", reminderId: r.id, reason: "no_response" }, now);
  }
  return s;
}
