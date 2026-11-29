// K11 §1. "Delete this customer": erases the name and phone, keeps the record id, so ledger totals still point at
// it. The ledger itself is not touched (append-only, K03). Owner only: the role check is in deleteCustomer (K10 §1).
import { balance } from "../ledger/ledger";
import type { LedgerState } from "../ledger/types";
import type { Actor } from "../auth/writes";
import { deleteCustomer, type CustomerRecord } from "../shop/shop";

export interface ErasureResult {
  customers: CustomerRecord[];
  /** Balance in paise, read from the untouched ledger. Kept for the shop's tax records (K11 §1). */
  balancePaise: number;
}

export function eraseCustomer(
  actor: Actor, customers: CustomerRecord[], state: LedgerState, customerId: string, atIso: string,
): ErasureResult {
  const balancePaise = balance(state, customerId);
  const next = deleteCustomer(actor, customers, customerId, atIso);
  return { customers: next, balancePaise };
}
