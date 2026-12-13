// K09 §6. Minimal sync server: accepts outbox batches, stores them per shop, serves the latest state of each record for a new device.
// Usage: SYNC_TOKEN=<secret> node scripts/sync-server.mjs
// Env: SYNC_TOKEN (required), SYNC_PORT (default 8787), SYNC_HOST (default 127.0.0.1),
//      SYNC_DATA_FILE (default data/sync-rows.ndjson), SYNC_ORIGINS (comma list of browser origins allowed to call it).
// Writes are durable before the ack: a row is appended to the data file, then acked. Payloads and phone numbers are never logged.
import { createServer } from "node:http";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { timingSafeEqual } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const TABLES = new Set(["entries", "bills", "customers", "items", "meta"]);
const OPS = new Set(["upsert", "append"]);
const MAX_BODY = 1024 * 1024;

/** Checks one outbox row at the trust boundary. Returns an error string, or null when the row is well formed. */
export function rowError(r) {
  if (!r || typeof r !== "object") return "row is not an object";
  if (typeof r.id !== "string" || r.id === "" || r.id.length > 100) return "bad id";
  if (!TABLES.has(r.table)) return "bad table";
  if (typeof r.recordId !== "string" || r.recordId === "" || r.recordId.length > 100) return "bad recordId";
  if (!OPS.has(r.op)) return "bad op";
  if (typeof r.deviceId !== "string" || typeof r.createdAt !== "string") return "bad device or time";
  if (r.payload === undefined) return "missing payload";
  return null;
}

/** Rows held in memory and in an append-only NDJSON file. A row id is stored once; a repeated id is acked again. */
export async function openRowStore(file) {
  const rows = new Map();
  await mkdir(path.dirname(file), { recursive: true });
  let text = "";
  try {
    text = await readFile(file, "utf8");
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const r = JSON.parse(line);
      if (!rows.has(r.id)) rows.set(r.id, r);
    } catch {
      // A torn last line from a crash: skip it. Its row was never acked.
    }
  }
  return {
    /** Stores the new rows, then returns every id in the batch as acked. Throws (and stores nothing) if the file write fails. */
    async accept(batch) {
      const fresh = [];
      for (const r of batch) {
        if (rows.has(r.id) || fresh.some((f) => f.id === r.id)) continue;
        fresh.push(r);
      }
      if (fresh.length > 0) {
        await appendFile(file, fresh.map((r) => JSON.stringify(r) + "\n").join(""));
        for (const r of fresh) rows.set(r.id, r);
      }
      return batch.map((r) => r.id);
    },
    /**
     * The latest state of every record. Entries are append-only, so the first write wins. Other records are upserts,
     * so the row with the later createdAt wins (K09 §3, last-write-wins for mutable records).
     */
    records() {
      const latest = new Map();
      for (const r of rows.values()) {
        const key = r.table + "\u0000" + r.recordId;
        const cur = latest.get(key);
        if (!cur) latest.set(key, r);
        else if (r.table !== "entries" && r.createdAt >= cur.createdAt) latest.set(key, r);
      }
      return [...latest.values()].map((r) => ({ table: r.table, recordId: r.recordId, payload: r.payload }));
    },
  };
}

function sameToken(given, expected) {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw Object.assign(new Error("too large"), { status: 413 });
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("bad json"), { status: 400 });
  }
}

export async function createSyncServer({ token, dataFile, allowedOrigins = [] }) {
  if (!token || token.length < 16) throw new Error("SYNC_TOKEN must be set (16+ characters)");
  const store = await openRowStore(dataFile);
  const origins = new Set(allowedOrigins);

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    const origin = req.headers.origin;
    const cors = origin && origins.has(origin)
      ? { "Access-Control-Allow-Origin": origin, Vary: "Origin", "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "GET, POST" }
      : {};
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors).end();
      return;
    }
    const auth = req.headers.authorization || "";
    const given = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!given || !sameToken(given, token)) {
      send(res, 401, { error: "unauthorized" }, cors);
      return;
    }
    try {
      if (req.method === "POST" && url.pathname === "/api/sync/push") {
        const body = await readJson(req);
        const rows = Array.isArray(body?.rows) ? body.rows : null;
        if (!rows) throw Object.assign(new Error("rows missing"), { status: 400 });
        for (const r of rows) {
          if (rowError(r)) throw Object.assign(new Error("bad row"), { status: 400 });
        }
        const acked = await store.accept(rows);
        console.log(`push rows=${rows.length} acked=${acked.length}`);
        send(res, 200, { acked }, cors);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/sync/pull") {
        send(res, 200, { records: store.records() }, cors);
        return;
      }
      send(res, 404, { error: "not found" }, cors);
    } catch (e) {
      const status = e.status || 500;
      if (status === 500) console.error("sync error:", e.code || "unexpected");
      send(res, status, { error: status === 500 ? "server error" : e.message }, cors);
    }
  });

  return {
    server,
    /** Starts listening and resolves with the bound port (0 picks a free port). */
    listen(port, host = "127.0.0.1") {
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => resolve(server.address().port));
      });
    },
    close() {
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

// Run directly: node scripts/sync-server.mjs
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const sync = await createSyncServer({
    token: process.env.SYNC_TOKEN || "",
    dataFile: process.env.SYNC_DATA_FILE || path.join(here, "..", "data", "sync-rows.ndjson"),
    allowedOrigins: (process.env.SYNC_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean),
  });
  const port = await sync.listen(Number(process.env.SYNC_PORT || 8787), process.env.SYNC_HOST || "127.0.0.1");
  console.log(`Lekhni sync server on http://127.0.0.1:${port}`);
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => void sync.close().then(() => process.exit(0)));
}
