// K09 §3, §6. The shop's records other than ledger entries (profile, session, customers, items, bills), and how a pulled
// snapshot becomes app state. Pure: no fetch, no clock, no DOM. Entries travel through the outbox (hook.record).
import { newSession } from "../engine/engine";
import type { Customer, Item, Shop, Lang } from "../engine/types";
import type { Bill, StoredEntry } from "../ledger/types";
import type { CustomerRecord } from "../shop/shop";
import type { Profile, Saved } from "../ui/state";
import type { ServerRecord } from "./engine";

export interface ReplicaRecord {
  table: "meta" | "customers" | "items" | "bills";
  recordId: string;
  payload: unknown;
}

export interface CustomerPayload {
  customer: Customer | null;
  record: CustomerRecord | null;
}

/** Everything in the saved state that syncs as its own record. Entries are not here (they are append-only, K09 §3). */
export function stateRecords(saved: Saved): ReplicaRecord[] {
  const out: ReplicaRecord[] = [];
  const s = saved.session;
  if (s) {
    out.push({ table: "meta", recordId: "session", payload: { shop: s.shop, lang: s.lang } });
    for (const i of s.items) out.push({ table: "items", recordId: i.name, payload: i });
    for (const b of s.ledger.bills) out.push({ table: "bills", recordId: b.id, payload: b });
  }
  if (saved.profile) out.push({ table: "meta", recordId: "profile", payload: saved.profile });
  const customers = new Map<string, CustomerPayload>();
  for (const c of s?.customers ?? []) customers.set(c.id, { customer: c, record: null });
  for (const r of saved.customerRecords ?? []) customers.set(r.id, { customer: customers.get(r.id)?.customer ?? null, record: r });
  for (const [id, payload] of customers) out.push({ table: "customers", recordId: id, payload });
  return out;
}

export interface PulledSnapshot {
  session: { shop: Shop; lang: Lang } | null;
  profile: Profile | null;
  customers: CustomerPayload[];
  items: Item[];
  bills: Bill[];
  entries: StoredEntry[];
}

/** Sorts the server's latest records by table. Unknown tables are ignored. */
export function pulledSnapshot(records: ServerRecord[]): PulledSnapshot {
  const snap: PulledSnapshot = { session: null, profile: null, customers: [], items: [], bills: [], entries: [] };
  for (const r of records) {
    if (r.table === "entries") snap.entries.push(r.payload as StoredEntry);
    else if (r.table === "bills") snap.bills.push(r.payload as Bill);
    else if (r.table === "items") snap.items.push(r.payload as Item);
    else if (r.table === "customers") snap.customers.push(r.payload as CustomerPayload);
    else if (r.table === "meta" && r.recordId === "session") snap.session = r.payload as PulledSnapshot["session"];
    else if (r.table === "meta" && r.recordId === "profile") snap.profile = r.payload as Profile;
  }
  return snap;
}

/**
 * A new device (no session yet) takes the shop's session from the snapshot. A device that already has a session only
 * adds the entries and bills it lacks (union by id); its own records are kept as they are (no merge rules yet).
 */
export function mergeSaved(saved: Saved, snap: PulledSnapshot): Saved {
  if (!saved.session && snap.session) {
    const customers = snap.customers.map((c) => c.customer).filter((c): c is Customer => c !== null);
    const session = {
      ...newSession(snap.session.shop, customers, snap.items, snap.session.lang),
      ledger: { entries: snap.entries, bills: snap.bills },
    };
    const customerRecords = snap.customers.map((c) => c.record).filter((r): r is CustomerRecord => r !== null);
    return { session, profile: saved.profile ?? snap.profile, customerRecords };
  }
  if (!saved.session) return saved.profile || !snap.profile ? saved : { ...saved, profile: snap.profile };
  const haveEntries = new Set(saved.session.ledger.entries.map((e) => e.id));
  const haveBills = new Set(saved.session.ledger.bills.map((b) => b.id));
  const addEntries = snap.entries.filter((e) => !haveEntries.has(e.id));
  const addBills = snap.bills.filter((b) => !haveBills.has(b.id));
  if (addEntries.length === 0 && addBills.length === 0) return saved;
  return {
    ...saved,
    session: {
      ...saved.session,
      ledger: {
        entries: [...saved.session.ledger.entries, ...addEntries],
        bills: [...saved.session.ledger.bills, ...addBills],
      },
    },
  };
}
