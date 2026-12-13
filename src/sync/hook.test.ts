// K09 wiring checks: the UI's ledger entries reach the outbox once, sync, and show the right owner status.
import { describe, expect, it } from "vitest";
import type { StoredEntry } from "../ledger/types";
import { MemoryStore } from "../store/store";
import { FakeNetwork, FakeServer } from "./fakes";
import { startSyncHook } from "./hook";
import type { OwnerStatus } from "./status";

const T0 = Date.UTC(2026, 10, 29, 10, 0);

const entry = (id: string, amountPaise: number): StoredEntry => ({
  id,
  customerId: "cust-1",
  kind: "credit_sale",
  amountPaise,
  reversesEntryId: null,
  confirmedByUser: true,
  shopId: "shop-1",
  billId: null,
  createdAt: "2026-11-29T10:00:00+05:30",
  source: "text",
  note: null,
});

async function setup(net: FakeNetwork | null) {
  const statuses: OwnerStatus[] = [];
  const store = new MemoryStore();
  const hook = await startSyncHook({
    store,
    transport: net ?? undefined,
    now: () => T0,
    onStatus: (s) => statuses.push(s),
    listenOnline: false,
  });
  return { store, hook, statuses, last: () => statuses[statuses.length - 1] };
}

describe("sync hook", () => {
  it("with no server configured, new entries stay pending and show the offline text", async () => {
    const { hook, last } = await setup(null);
    hook.record([entry("e1", 100), entry("e2", 200)]);
    await hook.flush();
    expect(last()).toEqual({ text: "Offline — 2 entries pending", tone: "warn" });
  });

  it("with a reachable server, entries are sent and the owner sees the saved text", async () => {
    const server = new FakeServer();
    const { hook, last } = await setup(new FakeNetwork(server));
    hook.record([entry("e1", 100), entry("e2", 200)]);
    await hook.flush();
    expect(server.entryCount).toBe(2);
    expect(last()).toEqual({ text: "Sab save ho gaya", tone: "ok" });
  });

  it("the same entries recorded again are not added to the outbox or sent twice", async () => {
    const server = new FakeServer();
    const { hook, store } = await setup(new FakeNetwork(server));
    const list = [entry("e1", 100)];
    hook.record(list);
    hook.record(list);
    hook.record(list);
    await hook.flush();
    expect(server.rowCount).toBe(1);
    expect(await store.getAll("outbox")).toEqual([]);
  });

  it("entries already in the outbox are not added again after a restart", async () => {
    const store = new MemoryStore();
    const net = new FakeNetwork(new FakeServer());
    net.offline = true;
    const first = await startSyncHook({ store, transport: net, now: () => T0, onStatus: () => undefined, listenOnline: false });
    first.record([entry("e1", 100)]);
    await first.flush();
    const second = await startSyncHook({ store, transport: net, now: () => T0, onStatus: () => undefined, listenOnline: false });
    second.record([entry("e1", 100)]);
    await second.flush();
    expect(await store.getAll("outbox")).toHaveLength(1);
  });

  it("back online sends at once, without waiting out the backoff window", async () => {
    const server = new FakeServer();
    const net = new FakeNetwork(server);
    net.offline = true;
    const { hook, last } = await setup(net);
    hook.record([entry("e1", 100)]);
    await hook.flush();
    expect(last()).toEqual({ text: "Offline — 1 entries pending", tone: "warn" });
    net.offline = false; // the clock is fixed in these tests, so only wake() can end the window
    await hook.wake();
    expect(server.entryCount).toBe(1);
    expect(last()).toEqual({ text: "Sab save ho gaya", tone: "ok" });
  });

  it("a cleared ledger reports zero pending, even though its old outbox rows are still in the store", async () => {
    const store = new MemoryStore();
    let ledgerHas = new Set<string>();
    const statuses: OwnerStatus[] = [];
    const hook = await startSyncHook({
      store,
      now: () => T0,
      onStatus: (s) => statuses.push(s),
      listenOnline: false,
      isCurrent: (row) => ledgerHas.has(row.recordId),
    });
    ledgerHas = new Set(["e1", "e2"]);
    hook.record([entry("e1", 100), entry("e2", 200)]);
    await hook.flush();
    expect(statuses[statuses.length - 1]).toEqual({ text: "Offline — 2 entries pending", tone: "warn" });
    expect((await store.getAll("outbox")).length).toBe(2); // the rows stay; nothing is deleted

    ledgerHas = new Set(); // storage cleared: the ledger no longer holds these records
    await hook.wake();
    expect(statuses[statuses.length - 1]).toEqual({ text: "Sab save ho gaya", tone: "ok" });
    expect((await store.getAll("outbox")).length).toBe(2);
  });
});
