// K09 §6, §7. The real sync server (scripts/sync-server.mjs) on a random localhost port, reached over HTTP through
// httpTransport. Same checks as sync.test.ts, but the wire is real. Data files go to a temp dir.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSyncServer } from "../../scripts/sync-server.mjs";
import { MemoryStore } from "../store/store";
import { NetworkError, ServerError, SyncEngine, type Transport } from "./engine";
import { httpTransport } from "./httpTransport";
import { OutboxWriter, type OutboxRow } from "./outbox";

const TOKEN = "test-token-0123456789";
const T0 = Date.UTC(2026, 10, 29, 10, 0);

let dir: string;
let running: { close(): Promise<void>; port: number }[] = [];

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "lekhni-sync-"));
  running = [];
});
afterEach(async () => {
  for (const s of running) await s.close();
  rmSync(dir, { recursive: true, force: true });
});

async function startServer(dataFile = path.join(dir, "rows.ndjson"), token = TOKEN) {
  const s = await createSyncServer({ token, dataFile });
  const port = await s.listen(0);
  const handle = { port, close: () => s.close() };
  running.push(handle);
  return handle;
}

function clock() {
  let t = T0;
  return { now: () => t, advance: (ms: number) => void (t += ms) };
}

function device(name: string, transport: Transport, c: { now: () => number }) {
  const store = new MemoryStore();
  const writer = new OutboxWriter(store, name, c.now);
  const engine = new SyncEngine({ store, transport, now: c.now });
  return { store, writer, engine };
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

const outbox = (d: { store: MemoryStore }) => d.store.getAll<OutboxRow>("outbox");

describe("sync server over HTTP (K09 §6)", () => {
  it("refuses requests without the right token, and stores nothing", async () => {
    const srv = await startServer();
    const url = `http://127.0.0.1:${srv.port}`;
    const noAuth = await fetch(`${url}/api/sync/pull`);
    expect(noAuth.status).toBe(401);
    const wrong = await fetch(`${url}/api/sync/pull`, { headers: { authorization: "Bearer nope" } });
    expect(wrong.status).toBe(401);
    const c = clock();
    const d = device("dev-a", httpTransport({ url, token: "nope-nope-nope-nope" }), c);
    await d.writer.appendEntry(sale("e1", 100), "2026-11-29T10:00:00+05:30");
    await d.engine.syncOnce();
    expect(d.engine.current().status).toBe("error");
    expect((await outbox(d)).length).toBe(1);
  });

  it("an entry written offline reaches the server exactly once, even when the first ack is lost", async () => {
    const srv = await startServer();
    const real = httpTransport({ url: `http://127.0.0.1:${srv.port}`, token: TOKEN });
    let dropNext = true;
    const flaky: Transport = {
      async push(rows) {
        const res = await real.push(rows); // the server stores the batch...
        if (dropNext) {
          dropNext = false;
          throw new NetworkError("response lost"); // ...then the answer is lost on the way back
        }
        return res;
      },
      pull: real.pull,
    };
    const c = clock();
    const d = device("dev-a", flaky, c);
    await d.writer.appendEntry(sale("e1", 100), "2026-11-29T10:00:00+05:30");
    await d.engine.syncOnce();
    expect((await outbox(d)).length).toBe(1);
    c.advance(2000);
    await d.engine.syncOnce();
    expect(await outbox(d)).toEqual([]);
    const pulled = await real.pull();
    expect(pulled.filter((r) => r.recordId === "e1").length).toBe(1);
  });

  it("two devices append offline; after both sync the server and both devices hold the union once", async () => {
    const srv = await startServer();
    const transport = httpTransport({ url: `http://127.0.0.1:${srv.port}`, token: TOKEN });
    const c = clock();
    const a = device("dev-a", transport, c);
    const b = device("dev-b", transport, c);
    await a.writer.appendEntry(sale("a1", 100), "2026-11-29T10:00:00+05:30");
    await a.writer.appendEntry(sale("a2", 200), "2026-11-29T10:00:01+05:30");
    await b.writer.appendEntry(sale("b1", 300), "2026-11-29T10:00:02+05:30");
    await a.engine.syncOnce();
    await b.engine.syncOnce();
    await a.engine.syncOnce();
    const ids = (await transport.pull()).map((r) => r.recordId).sort();
    expect(ids).toEqual(["a1", "a2", "b1"]);
    expect(await a.engine.pullEntries()).toBe(1); // a receives b1
    expect(await b.engine.pullEntries()).toBe(2); // b receives a1, a2
    expect((await a.store.getAll<{ id: string }>("entries")).map((e) => e.id).sort()).toEqual(["a1", "a2", "b1"]);
    expect((await b.store.getAll<{ id: string }>("entries")).map((e) => e.id).sort()).toEqual(["a1", "a2", "b1"]);
  });

  it("a server error sends nothing as acked and keeps every row in the outbox", async () => {
    const srv = await startServer();
    const c = clock();
    const d = device("dev-a", httpTransport({ url: `http://127.0.0.1:${srv.port}`, token: "wrong-token-wrong" }), c);
    await d.writer.appendEntry(sale("e1", 100), "2026-11-29T10:00:00+05:30");
    await d.writer.appendEntry(sale("e2", 200), "2026-11-29T10:00:01+05:30");
    await expect(httpTransport({ url: `http://127.0.0.1:${srv.port}`, token: "wrong-token-wrong" }).push([])).rejects.toBeInstanceOf(ServerError);
    await d.engine.syncOnce();
    const rows = await outbox(d);
    expect(rows.map((r) => r.id).length).toBe(2);
    expect(rows.every((r) => r.attempts === 1 && r.lastError === "server 401")).toBe(true);
  });

  it("a malformed row fails the whole batch and nothing is stored", async () => {
    const srv = await startServer();
    const url = `http://127.0.0.1:${srv.port}`;
    const bad = await fetch(`${url}/api/sync/push`, {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ rows: [{ id: "x1", table: "entries", recordId: "e1", op: "append", payload: {}, deviceId: "d", createdAt: "t" }, { id: "x2", table: "outbox", recordId: "e2", op: "append", payload: {}, deviceId: "d", createdAt: "t" }] }),
    });
    expect(bad.status).toBe(400);
    const pull = await fetch(`${url}/api/sync/pull`, { headers: { authorization: `Bearer ${TOKEN}` } });
    expect((await pull.json()).records).toEqual([]);
  });

  it("rows survive a server restart (stored before the ack)", async () => {
    const dataFile = path.join(dir, "rows.ndjson");
    const first = await startServer(dataFile);
    const c = clock();
    const d = device("dev-a", httpTransport({ url: `http://127.0.0.1:${first.port}`, token: TOKEN }), c);
    await d.writer.appendEntry(sale("e1", 100), "2026-11-29T10:00:00+05:30");
    await d.engine.syncOnce();
    expect(await outbox(d)).toEqual([]);
    await first.close();
    running = [];
    const second = await startServer(dataFile);
    const records = await httpTransport({ url: `http://127.0.0.1:${second.port}`, token: TOKEN }).pull();
    expect(records.map((r) => r.recordId)).toEqual(["e1"]);
  });

  it("a server that is down leaves the outbox intact and reports offline", async () => {
    const srv = await startServer();
    const url = `http://127.0.0.1:${srv.port}`;
    await srv.close();
    running = [];
    const c = clock();
    const d = device("dev-a", httpTransport({ url, token: TOKEN }), c);
    await d.writer.appendEntry(sale("e1", 100), "2026-11-29T10:00:00+05:30");
    const s = await d.engine.syncOnce();
    expect(s.status).toBe("offline");
    expect((await outbox(d)).length).toBe(1);
  });
});
