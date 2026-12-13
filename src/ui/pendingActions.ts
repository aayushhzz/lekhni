// K17 §4.1, §4.2. Every pending state has one-tap actions in all three languages, and an open question
// past the 10-minute window shows "samay khatam" with a retry, not a silent disappearance.
import { TEN_MINUTES_MS, type PendingBody } from "../engine/types";
import type { LabelKey } from "./labels";

/** The one-tap labels each pending state shows (the yes/no pair, the choices, or cancel). */
export const PENDING_ACTIONS: Record<PendingBody["kind"], LabelKey[]> = {
  confirm: ["haan", "nahi"],
  ask_credit: ["udhaar_label", "cash_label", "cancel_action"],
  pick_customer: ["cancel_action"],
  new_customer: ["haan", "nahi"],
  new_item: ["haan", "nahi"],
  ask_unit: ["haan", "cancel_action"],
  ask_amount: ["cancel_action"],
  ask_item: ["cancel_action"],
};

/** True when the open question is older than the 10-minute window (S5). Pure: the caller gives the clock. */
export function pendingExpired(p: { asOfMs: number }, nowMs: number): boolean {
  return nowMs - p.asOfMs > TEN_MINUTES_MS;
}
