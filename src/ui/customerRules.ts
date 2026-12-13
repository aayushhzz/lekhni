// K17 §2.2, §2.5, §6.2. Pure helpers for the khata screens. No clock, no DOM: time and entries come in.
import { matchCustomers } from "../engine/resolve";
import type { Customer } from "../engine/types";
import type { StoredEntry } from "../ledger/types";
import { formatINR } from "../domain/money";

export type AddCustomerOutcome =
  | { kind: "empty" }
  | { kind: "duplicate"; existingId: string; name: string }
  | { kind: "added"; customer: Customer };

/** Adds a customer unless the name already exists. `force` is the explicit "naya khata" tap (C3/C4). */
export function addCustomerOutcome(
  customers: Customer[], rawName: string, newId: () => string, force = false,
): AddCustomerOutcome {
  const name = rawName.trim();
  if (name === "") return { kind: "empty" };
  const hit = matchCustomers(customers, name)[0];
  if (hit && !force) return { kind: "duplicate", existingId: hit.id, name };
  return { kind: "added", customer: { id: newId(), name, phoneLast4: null, lastVisit: null } };
}

/** Whole days since the last payment that was not reversed. Null when the customer never paid. */
export function daysSinceLastPayment(entries: StoredEntry[], customerId: string, nowIso: string): number | null {
  const reversed = new Set(entries.flatMap((e) => (e.reversesEntryId ? [e.reversesEntryId] : [])));
  let last: string | null = null;
  for (const e of entries) {
    if (e.customerId !== customerId || e.kind !== "payment" || reversed.has(e.id)) continue;
    if (last === null || e.createdAt > last) last = e.createdAt;
  }
  if (last === null) return null;
  const days = Math.floor((Date.parse(nowIso) - Date.parse(last)) / 86_400_000);
  return Math.max(0, days);
}

/** Running balance after each entry of one customer, keyed by entry id. Entries are in ledger (time) order. */
export function runningBalances(entries: StoredEntry[], customerId: string): Map<string, number> {
  const out = new Map<string, number>();
  let run = 0;
  for (const e of entries) {
    if (e.customerId !== customerId) continue;
    run += e.amountPaise;
    out.set(e.id, run);
  }
  return out;
}

/** Statement lines for K15 `statement`: date, kind and amount, oldest first. */
export function statementLines(entries: StoredEntry[], customerId: string): string[] {
  const KIND: Record<string, string> = { credit_sale: "udhaar", cash_sale: "cash", payment: "payment", reversal: "ulta" };
  return entries
    .filter((e) => e.customerId === customerId)
    .map((e) => `${e.createdAt.slice(0, 10)} ${KIND[e.kind] ?? e.kind} ${e.amountPaise < 0 ? "-" : ""}${formatINR(Math.abs(e.amountPaise), { alwaysPaise: true })}`);
}
