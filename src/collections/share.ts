// K21 §1 A2, §6. A person taps approve, then share. The text leaves through the phone's own share sheet (K17 §1.1),
// never by the app. Only owner or counter (customer.write) may approve or share. Nothing here logs.
import { authorize } from "../auth/roles";
import type { Actor } from "../auth/writes";
import { balance } from "../ledger/ledger";
import type { LedgerState } from "../ledger/types";
import type { CustomerRecord } from "../shop/shop";
import { shareText, type TextShareEnv, type TextShareResult } from "../share/textShare";
import type { Lang } from "../engine/types";
import { next, project, type CollectionsState } from "./state";
import { draftReminder } from "./templates";

/** The owner's or counter's tap on approve. Only the approve event is added; nothing is sent. */
export function approveReminder(actor: Actor, state: CollectionsState, reminderId: string, now: string): CollectionsState {
  authorize(actor.role, "customer.write");
  return next(state, { type: "approve", reminderId }, now);
}

export interface ShareInput {
  actor: Actor;
  state: CollectionsState;
  reminderId: string;
  ledger: LedgerState;
  customers: Pick<CustomerRecord, "id" | "name" | "phone" | "consent" | "deletedAt">[];
  shopName: string;
  upiId: string | null;
  lang: Lang;
  now: string;
  env: TextShareEnv;
}

export interface ShareOutcome {
  state: CollectionsState;
  result: TextShareResult | "dropped";   // dropped: no send; the reminder is closed with a reason
  text: string | null;                   // the text that was offered to the share sheet, rebuilt from the ledger now
}

/**
 * Shares an approved reminder. The text is drafted from the ledger at this moment (K21 T3), so a payment recorded
 * after approval changes the amount. A shared event is added only when the share sheet opened (or the text was
 * copied); a cancelled share changes nothing. No phone, consent or balance left: the reminder is dropped, not sent.
 */
export async function shareReminder(p: ShareInput): Promise<ShareOutcome> {
  authorize(p.actor.role, "customer.write");
  const r = project(p.state).find((x) => x.id === p.reminderId);
  if (!r) throw new RangeError(`reminder ${p.reminderId} not found`);
  if (r.status !== "approved") throw new RangeError("only an approved reminder can be shared");

  const c = p.customers.find((x) => x.id === r.customerId);
  if (!c || c.deletedAt || !c.phone || !c.consent) {
    return { state: next(p.state, { type: "close", reminderId: r.id, reason: "consent_or_customer_removed" }, p.now), result: "dropped", text: null };
  }
  const bal = balance(p.ledger, c.id);
  if (bal <= 0) {
    return { state: next(p.state, { type: "close", reminderId: r.id, reason: "paid_before_share" }, p.now), result: "dropped", text: null };
  }

  const text = draftReminder({
    lang: p.lang, level: r.level as 1 | 2 | 3, shopName: p.shopName, customerName: c.name, balancePaise: bal, upiId: p.upiId,
  });
  const result = await shareText(text, p.env);
  if (result === "cancelled" || result === "copy_failed") return { state: p.state, result, text: null };
  return { state: next(p.state, { type: "share", reminderId: r.id }, p.now), result, text };
}
