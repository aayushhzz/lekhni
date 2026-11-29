// K09 §7. Sync checks with a fake server and a fake network. No browser, no real API.
import { describe, expect, it } from "vitest";
import { MemoryStore } from "../store/store";
import { backoffMs, SyncEngine } from "./engine";
import { FakeNetwork, FakeServer } from "./fakes";
import { OutboxRow, OutboxWriter, ulid } from "./outbox";
import { ownerStatus } from "./status";

const T0 = Date.UTC(2026, 10, 29, 10, 0);

function clock() {
  let t = T0;
  return { now: () => t, advance: (ms: number) => void (t += ms) };
}

function device(name: string, net: FakeNetwork, c: { now: () => number }, batchSize?: number) {
  const store = new MemoryStore();
  const writer = new OutboxWriter(store, name, c.now);
  const engine = new SyncEngine({ store, transport: net, now: c.now, batchSize });
  return { name, store, writer, engine };
}

const sale = (id: string, amountPaise: number) => ({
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

const outbox = async (d: { store: MemoryStore }) => d.store.getAll<OutboxRow>("outbox");
const localEntryIds = async (d: { store: MemoryStore }) =>
  (await d.store.getAll<{ id: string }>("entries")).map((e) => e.id);

describe("backoff (K09 §2)", () => {
  it("doubles from 2 s and caps at 5 minutes", () => {
    expect([1, 2, 3, 4].map(backoffMs)).toEqual([2000, 4000, 8000, 16000]);
    expect(backoffMs(20)).toBe(5 * 60 * 1000);
    expect(backoffMs(0)).toBe(0);
  });
});

describe("outbox write is one step (K09 §2)", () => {
  it("a change that fails validation writes neither the record nor an outbox row", async () => {
    const c = clock();
    const store = new MemoryStore();
    const writer = new OutboxWriter(store, "dev-a", c.now);
    await expect(
      writer.write(
        [
          {
            table: "entries",
            recordId: "e1",
            op: "append",
            payload: sale("e1", 100),
            ops: [{ op: "put", table: "entries", key: "e1", value: sale("e1", 100) }, { op: "put", table: "nope" as never, key: "x", value: 1 }],
          },
        ],
        "2026-11-29T10:00:00+05:30",
      ),
    ).rejects.toThrow();
    expect(await store.getAll("entries")).toEqual([]);
    expect(await store.getAll("outbox")).toEqual([]);
  });

  it("a successful append writes the record and exactly one outbox row", async () => {
    const c = clock();
    const d = device("dev-a", new FakeNetwork(new FakeServer()), c);
    await d.writer.appendEntry(sale("e1", 5000), "2026-11-29T10:00:00+05:30");
    expect(await localEntryIds(d)).toEqual(["e1"]);
    const rows = await outbox(d);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ table: "entries", recordId: "e1", op: "append", deviceId: "dev-a", attempts: 0 });
  });
});

describe("lost ack then retry (K09 §7)", () => {
  it("an entry written offline reaches the server exactly once, even when the first ack is lost", async () => {
    const c = clock();
    const server = new FakeServer();
    const net = new FakeNetwork(server);
    const d = device("dev-a", net, c);
    await d.writer.appendEntry(sale("e1", 7000), "2026-11-29T10:00:00+05:30");

    net.dropResponses = 1; // server stores the batch, the response never arrives
    const first = await d.engine.syncOnce();
    expect(first.status).toBe("offline");
    expect(server.entryCount).toBe(1);
    expect(await outbox(d)).toHaveLength(1); // not acked, so still in the outbox

    c.advance(2000); // wait out the 2 s backoff
    const second = await d.engine.syncOnce();
    expect(second).toMatchObject({ status: "idle", pending: 0 });
    expect(server.entryCount).toBe(1);
    expect(server.rowCount).toBe(1); // the retry was deduplicated by row id
    expect(await outbox(d)).toEqual([]);
  });

  it("no request is sent while the backoff window is open", async () => {
    const c = clock();
    const server = new FakeServer();
    const net = new FakeNetwork(server);
    const d = device("dev-a", net, c);
    await d.writer.appendEntry(sale("e1", 100), "2026-11-29T10:00:00+05:30");
    net.offline = true;
    await d.engine.syncOnce();
    const calls = server.pushCalls;
    net.offline = false;
    c.advance(1000); // still inside the 2 s window
    await d.engine.syncOnce();
    expect(server.pushCalls).toBe(calls);
  });
});

describe("two devices append offline (K09 §3, union with no duplicates)", () => {
  it("after both sync, the server and both devices hold the union once", async () => {
    const c = clock();
    const server = new FakeServer();
    const net = new FakeNetwork(server);
    const a = device("dev-a", net, c);
    const b = device("dev-b", net, c);

    net.offline = true;
    await a.writer.appendEntry(sale(ulid(c.now()), 1000), "2026-11-29T10:00:00+05:30");
    await a.writer.appendEntry(sale(ulid(c.now()), 2000), "2026-11-29T10:00:01+05:30");
    await b.writer.appendEntry(sale(ulid(c.now()), 3000), "2026-11-29T10:00:02+05:30");

    net.offline = false;
    await a.engine.syncOnce();
    await b.engine.syncOnce();
    await a.engine.pullEntries();
    await b.engine.pullEntries();
    await a.engine.pullEntries(); // a second pull must add nothing

    expect(server.entryCount).toBe(3);
    for (const d of [a, b]) {
      const ids = await localEntryIds(d);
      expect(ids).toHaveLength(3);
      expect(new Set(ids).size).toBe(3);
    }
    expect((await localEntryIds(a)).sort()).toEqual((await localEntryIds(b)).sort());
  });
});

describe("failed batch leaves the outbox intact (K09 §7)", () => {
  it("a server error sends nothing and keeps every row, with the attempt recorded", async () => {
    const c = clock();
    const server = new FakeServer();
    const net = new FakeNetwork(server);
    const d = device("dev-a", net, c);
    await d.writer.appendEntry(sale("e1", 100), "2026-11-29T10:00:00+05:30");
    await d.writer.appendEntry(sale("e2", 200), "2026-11-29T10:00:01+05:30");
    const before = (await outbox(d)).map((r) => r.id);

    net.rejectNext = 1;
    const st = await d.engine.syncOnce();
    expect(st).toMatchObject({ status: "error", pending: 2, lastError: "server 500" });
    expect(server.rowCount).toBe(0);
    const after = await outbox(d);
    expect(after.map((r) => r.id)).toEqual(before);
    expect(after.every((r) => r.attempts === 1 && r.lastError === "server 500")).toBe(true);
    expect(await localEntryIds(d)).toEqual(["e1", "e2"]); // local data is untouched
  });

  it("a partial ack removes only the leading acked rows; the rest are sent later, in order", async () => {
    const c = clock();
    const server = new FakeServer();
    const net = new FakeNetwork(server);
    const d = device("dev-a", net, c);
    for (const id of ["e1", "e2", "e3"]) await d.writer.appendEntry(sale(id, 100), "2026-11-29T10:00:00+05:30");

    net.ackLimit = 1;
    await d.engine.syncOnce();
    expect(await outbox(d)).toHaveLength(2);

    c.advance(2000);
    await d.engine.syncOnce();
    expect(await outbox(d)).toEqual([]);
    expect(server.entryCount).toBe(3);
    expect(server.rowCount).toBe(3);
  });

  it("batches are sent in write order, across several batches", async () => {
    const c = clock();
    const server = new FakeServer();
    const net = new FakeNetwork(server);
    const d = device("dev-a", net, c, 2);
    for (let i = 1; i <= 5; i++) await d.writer.appendEntry(sale(`e${i}`, i * 100), `2026-11-29T10:00:0${i}+05:30`);
    const st = await d.engine.syncOnce();
    expect(st.status).toBe("idle");
    expect(server.pushCalls).toBe(3);
    expect(server.pull().map((r) => r.recordId)).toEqual(["e1", "e2", "e3", "e4", "e5"]);
  });
});

describe("ids and status", () => {
  it("ulid ids sort by time and differ within one millisecond", () => {
    const a = ulid(1000);
    const b = ulid(2000);
    expect(a < b).toBe(true);
    expect(ulid(1000)).not.toBe(ulid(1000));
    expect(a).toHaveLength(26);
  });

  it("owner status texts", () => {
    expect(ownerStatus({ status: "idle", pending: 0 }).text).toBe("Sab save ho gaya");
    expect(ownerStatus({ status: "offline", pending: 3 }).text).toBe("Offline — 3 entries pending");
    expect(ownerStatus({ status: "error", pending: 1 }).text).toBe("Sync error, retry");
  });
});
