// K09 §3, §6: the shop's records sync to the server, and a new device restores them. Test data is invented.
import { describe, expect, it } from "vitest";
import type { Customer, Item, Session } from "../engine/types";
import type { Bill, StoredEntry } from "../ledger/types";
import type { CustomerRecord } from "../shop/shop";
import type { Profile, Saved } from "../ui/state";
import { MemoryStore } from "../store/store";
import { FakeNetwork, FakeServer } from "./fakes";
import { startSyncHook } from "./hook";
import { mergeSaved, pulledSnapshot, stateRecords } from "./restore";

const T0 = Date.UTC(2026, 11, 13, 10, 0);
const ISO = "2026-12-13T10:00:00+05:30";

const profile: Profile = { name: "Test Kirana", address: "Gali 1", phone: "", gstin: null, stateCode: null, upiId: null };
const customer = (id: string, name: string): Customer => ({ id, name, phoneLast4: "1234", lastVisit: null });
const record = (id: string, name: string): CustomerRecord => ({
  id, shopId: "shop-1", name, phone: "9000000001", consent: { at: ISO, recordedBy: "owner" }, deletedAt: null,
  source: "typed", aliases: [], contactRef: null, whatsappOptIn: null,
});
const entry = (id: string, customerId: string, amountPaise: number): StoredEntry => ({
  id, customerId, kind: "credit_sale", amountPaise, reversesEntryId: null, confirmedByUser: true,
  shopId: "shop-1", billId: null, createdAt: ISO, source: "text", note: null,
});
const bill = (id: string, customerId: string): Bill => ({ id, customerId, shopId: "shop-1", number: "TK/2026-27/0001" } as unknown as Bill);
const item = (name: string): Item => ({ name, aliases: [], unit: "kg" } as unknown as Item);

function savedWith(entries: StoredEntry[], bills: Bill[]): Saved {
  const session = {
    lang: "hinglish",
    shop: { id: "shop-1", prefix: "TK" },
    customers: [customer("c1", "Test Ramesh")],
    items: [item("Test Atta")],
    ledger: { entries, bills },
    pending: null,
  } as unknown as Session;
  return { session, profile, customerRecords: [record("c1", "Test Ramesh")] };
}

async function device(net: FakeNetwork) {
  const store = new MemoryStore();
  const hook = await startSyncHook({ store, transport: net, now: () => T0, onStatus: () => undefined, listenOnline: false });
  return { store, hook };
}

describe("stateRecords", () => {
  it("lists the shop records but never the ledger entries", () => {
    const recs = stateRecords(savedWith([entry("e1", "c1", 5000)], [bill("b1", "c1")]));
    const keys = recs.map((r) => `${r.table}:${r.recordId}`).sort();
    expect(keys).toEqual(["bills:b1", "customers:c1", "items:Test Atta", "meta:profile", "meta:session"]);
  });
});

describe("new device restore (K09 §6)", () => {
  it("takes the shop, customers, items, bills, entries and profile from the server", async () => {
    const server = new FakeServer();
    const net = new FakeNetwork(server);
    const a = await device(net);
    const saved = savedWith([entry("e1", "c1", 5000), entry("e2", "c1", 1200)], [bill("b1", "c1")]);
    a.hook.recordState(stateRecords(saved));
    a.hook.record(saved.session!.ledger.entries);
    await a.hook.flush();

    const b = await device(net);
    const restored = mergeSaved({ session: null, profile: null }, pulledSnapshot(await b.hook.pull()));
    expect(restored.session?.shop).toEqual(saved.session!.shop);
    expect(restored.session?.customers).toEqual(saved.session!.customers);
    expect(restored.session?.items).toEqual(saved.session!.items);
    expect(restored.session?.ledger.bills).toEqual(saved.session!.ledger.bills);
    expect(restored.session?.ledger.entries.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(restored.customerRecords).toEqual(saved.customerRecords);
    expect(restored.profile).toEqual(profile);
  });

  it("does not send back what it pulled (no outbox rows, no pending state)", async () => {
    const server = new FakeServer();
    const net = new FakeNetwork(server);
    const a = await device(net);
    const saved = savedWith([entry("e1", "c1", 5000)], [bill("b1", "c1")]);
    a.hook.recordState(stateRecords(saved));
    a.hook.record(saved.session!.ledger.entries);
    await a.hook.flush();
    const rowsBefore = server.rowCount;

    const b = await device(net);
    const restored = mergeSaved({ session: null, profile: null }, pulledSnapshot(await b.hook.pull()));
    b.hook.recordState(stateRecords(restored));
    b.hook.record(restored.session!.ledger.entries);
    await b.hook.flush();
    expect(server.rowCount).toBe(rowsBefore);
    expect(await b.store.getAll("outbox")).toEqual([]);
  });

  it("a device that already has a session adds only the entries and bills it lacks", () => {
    const local = savedWith([entry("e1", "c1", 5000)], [bill("b1", "c1")]);
    const snap = pulledSnapshot([
      { table: "entries", recordId: "e1", payload: entry("e1", "c1", 5000) },
      { table: "entries", recordId: "e2", payload: entry("e2", "c1", 700) },
      { table: "bills", recordId: "b2", payload: bill("b2", "c1") },
    ]);
    const merged = mergeSaved(local, snap);
    expect(merged.session?.ledger.entries.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(merged.session?.ledger.bills.map((b) => b.id)).toEqual(["b1", "b2"]);
    expect(mergeSaved(merged, snap)).toBe(merged);
  });
});

describe("state sync (K09 §2)", () => {
  it("queues a record only when it differs from this device's copy", async () => {
    const server = new FakeServer();
    const net = new FakeNetwork(server);
    const a = await device(net);
    const recs = stateRecords(savedWith([], [bill("b1", "c1")]));
    a.hook.recordState(recs);
    await a.hook.flush();
    const rows = server.rowCount;
    a.hook.recordState(recs);
    await a.hook.flush();
    expect(server.rowCount).toBe(rows);
  });
});
