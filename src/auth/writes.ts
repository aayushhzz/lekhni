// K10 §1. Guarded writes: each one resolves the actor from the session, checks the role and the shop, then calls
// the ledger. The ledger itself stays pure and has no notion of roles, so every money write goes through here.
import { appendEntry, cancelBill, issueBill, reverseEntry } from "../ledger/ledger";
import type { LedgerState, StoredEntry } from "../ledger/types";
import { authorize, type WriteAction } from "./roles";
import { resolveSession } from "./auth";
import { AuthError, type AuthState, type Role } from "./types";

export interface Actor {
  memberId: string;
  shopId: string;
  role: Role;
}

/** Turns a token into an actor. Throws if the session is missing, revoked or expired. */
export function actorFor(state: AuthState, token: string, nowMs: number): Actor {
  const { member } = resolveSession(state, token, nowMs);
  return { memberId: member.id, shopId: member.shopId, role: member.role };
}

/** The record must belong to the actor's shop (K11 §3: every query filters by shop id). */
function assertShop(actor: Actor, shopId: string): void {
  if (shopId !== actor.shopId) throw new AuthError("record belongs to another shop", "wrong_shop");
}

const ACTION_FOR_KIND: Record<StoredEntry["kind"], WriteAction> = {
  credit_sale: "sale.record",
  cash_sale: "sale.record",
  payment: "payment.record",
  reversal: "reversal.record",
  opening_balance: "customer.write",
};

/** Adds a plain entry (sale, payment, opening balance). */
export function guardedAppendEntry(actor: Actor, state: LedgerState, entry: StoredEntry): LedgerState {
  authorize(actor.role, ACTION_FOR_KIND[entry.kind]);
  assertShop(actor, entry.shopId);
  return appendEntry(state, entry);
}

export function guardedIssueBill(
  actor: Actor, state: LedgerState, p: Parameters<typeof issueBill>[1],
): LedgerState {
  authorize(actor.role, "bill.issue");
  assertShop(actor, p.shopId);
  return issueBill(state, p);
}

/** Cancels a bill. A counter user may only cancel a bill issued within the last day (K10 §5). */
export function guardedCancelBill(
  actor: Actor, state: LedgerState, p: Parameters<typeof cancelBill>[1], nowMs: number,
): LedgerState {
  const bill = state.bills.find((b) => b.id === p.billId);
  if (bill) {
    assertShop(actor, bill.shopId);
    authorize(actor.role, "bill.cancel", nowMs - Date.parse(bill.createdAt));
  } else {
    authorize(actor.role, "bill.cancel", undefined); // counter is refused; owner reaches cancelBill's "not found"
  }
  return cancelBill(state, p);
}

export function guardedReverseEntry(
  actor: Actor, state: LedgerState, p: Parameters<typeof reverseEntry>[1],
): LedgerState {
  authorize(actor.role, "reversal.record");
  const orig = state.entries.find((e) => e.id === p.entryId);
  if (orig) assertShop(actor, orig.shopId);
  return reverseEntry(state, p);
}
