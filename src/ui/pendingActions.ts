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
  new_item: ["haan", "nahi", "cancel_action"],
  ask_unit: ["haan", "cancel_action"],
  ask_amount: ["cancel_action"],
  ask_item: ["cancel_action"],
};

/** K17 §4.1: up to two shop items whose name starts like the unknown one (first 3 letters). Pure; the owner taps to pick. */
export function similarItemNames(unknown: string, shopItems: { name: string }[]): string[] {
  const head = unknown.trim().toLowerCase().slice(0, 3);
  if (head.length < 3) return [];
  return shopItems.map((it) => it.name).filter((n) => n.toLowerCase().startsWith(head)).slice(0, 2);
}

/** True when the open question is older than the 10-minute window (S5). Pure: the caller gives the clock. */
export function pendingExpired(p: { asOfMs: number }, nowMs: number): boolean {
  return nowMs - p.asOfMs > TEN_MINUTES_MS;
}
