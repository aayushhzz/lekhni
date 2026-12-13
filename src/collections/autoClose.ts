// K21 §3. A paid_claimed reminder closes by itself when a real payment for that customer is on the ledger after the
// reminder was shared. Pure: the ledger is read, never written; `now` comes in from the edge.
import { next, project, type CollectionsState } from "./state";
import type { LedgerState } from "../ledger/types";

export const PAYMENT_RECORDED_CLOSE = "payment_recorded";

/** A live payment is one that no reversal points at (reversals are append-only, K03). */
export function closePaidClaims(state: CollectionsState, ledger: LedgerState, now: string): CollectionsState {
  const reversed = new Set(ledger.entries.filter((e) => e.kind === "reversal" && e.reversesEntryId).map((e) => e.reversesEntryId));
  let s = state;
  for (const r of project(state)) {
    if (r.status !== "paid_claimed" || r.shareAt === null) continue;
    const since = Date.parse(r.shareAt);
    const paid = ledger.entries.some((e) =>
      e.kind === "payment" && e.customerId === r.customerId && !reversed.has(e.id) && Date.parse(e.createdAt) >= since);
    if (paid) s = next(s, { type: "close", reminderId: r.id, reason: PAYMENT_RECORDED_CLOSE }, now);
  }
  return s;
}
