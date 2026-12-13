// K17 §2.2, §2.5, §6.2. Pure helpers for the khata screens. No clock, no DOM: time and entries come in.
import { matchCustomers } from "../engine/resolve";
import type { Customer } from "../engine/types";
import type { StoredEntry } from "../ledger/types";
import { formatINR } from "../domain/money";
import { savePhone } from "../consent/consent";
import type { Actor } from "../auth/writes";
import type { CustomerRecord } from "../shop/shop";
import { AuthError } from "../auth/types";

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

/** The customer's lastVisit is never written by the ledger, so "Aaj" reads the latest entry day too. */
export function withLedgerVisit(customers: Customer[], entries: StoredEntry[]): Customer[] {
  return customers.map((c) => {
    const days = entries.filter((e) => e.customerId === c.id).map((e) => e.createdAt.slice(0, 10));
    const last = [c.lastVisit, ...days].filter((d): d is string => !!d).sort().pop() ?? null;
    return last === c.lastVisit ? c : { ...c, lastVisit: last };
  });
}

export type KhataChip = "all" | "due" | "adv" | "today";

/** K17 §2.4: filter chip, then search over name, aliases and the last 4 digits; sorted by balance due, biggest first. */
export function khataFilter(
  customers: Customer[], balanceOf: (customerId: string) => number, chip: KhataChip, query: string, today: string,
): { customer: Customer; balance: number }[] {
  const q = query.trim().toLowerCase();
  const digits = query.replace(/\D/g, "");
  return customers
    .map((customer) => ({ customer, balance: balanceOf(customer.id) }))
    .filter(({ customer: c, balance: b }) => {
      if (chip === "due" && b <= 0) return false;
      if (chip === "adv" && b >= 0) return false;
      if (chip === "today" && c.lastVisit !== today) return false;
      if (q === "") return true;
      if (c.name.toLowerCase().includes(q)) return true;
      if ((c.aliases ?? []).some((a) => a.toLowerCase().includes(q))) return true;
      return digits.length === 4 && c.phoneLast4 === digits;
    })
    .sort((a, b) => b.balance - a.balance || a.customer.name.localeCompare(b.customer.name));
}

export type RenameOutcome = { kind: "empty" } | { kind: "same" } | { kind: "renamed"; customer: Customer };

/** K17 §2.3: rename keeps the id (so the ledger is untouched) and keeps the old name as an alias. Not a ledger entry. */
export function renameOutcome(c: Customer, rawName: string): RenameOutcome {
  const name = rawName.trim();
  if (name === "") return { kind: "empty" };
  if (name === c.name) return { kind: "same" };
  const aliases = c.aliases ?? [];
  const next = aliases.includes(c.name) ? aliases : [...aliases, c.name];
  return { kind: "renamed", customer: { ...c, name, aliases: next } };
}

export type PhoneOutcome =
  | { kind: "saved"; records: CustomerRecord[]; phoneLast4: string }
  | { kind: "blocked"; reason: "consent_required" | "bad_phone" };

/** The K16 record behind a UI customer: updates name and aliases when it exists, creates it (source "typed") when not. */
export function upsertRecord(records: CustomerRecord[], shopId: string, c: Customer): CustomerRecord[] {
  if (records.some((r) => r.id === c.id)) {
    return records.map((r) => (r.id === c.id ? { ...r, name: c.name, aliases: c.aliases ?? [] } : r));
  }
  return [...records, {
    id: c.id, shopId, name: c.name, phone: null, consent: null, deletedAt: null,
    source: "typed", aliases: c.aliases ?? [], contactRef: null, whatsappOptIn: null,
  }];
}

/** The K16 phone and its last 4 digits for one customer, or null. The UI reads the phone only through this. */
export function phoneOf(records: CustomerRecord[], customerId: string): { phone: string; last4: string } | null {
  const r = records.find((x) => x.id === customerId);
  return r?.phone && r.consent ? { phone: r.phone, last4: r.phone.slice(-4) } : null;
}

/** K16 §8 "Contacts se hataein": clears phone, consent and opt-in together; name and ledger stay. */
export function removePhoneFromRecords(records: CustomerRecord[], customerId: string): CustomerRecord[] {
  return records.map((r) => (r.id === customerId ? { ...r, phone: null, consent: null, whatsappOptIn: null } : r));
}

/**
 * K17 §2.1: saves a phone on the K16 record through K16's savePhone, so the consent rule is enforced there, not
 * only in the form. `consentTicked` is the "customer ne bataya" tick; `nowIso` is the time the tick is recorded.
 */
export function savePhoneOutcome(
  actor: Actor, records: CustomerRecord[], c: Customer, rawPhone: string, consentTicked: boolean, nowIso: string,
): PhoneOutcome {
  try {
    const next = savePhone(actor, upsertRecord(records, actor.shopId, c), c.id, rawPhone, consentTicked ? { given: true, at: nowIso } : null);
    const p = phoneOf(next, c.id);
    if (!p) return { kind: "blocked", reason: "bad_phone" };
    return { kind: "saved", records: next, phoneLast4: p.last4 };
  } catch (err) {
    if (err instanceof AuthError && (err.code === "consent_required" || err.code === "bad_phone")) {
      return { kind: "blocked", reason: err.code };
    }
    throw err;
  }
}
