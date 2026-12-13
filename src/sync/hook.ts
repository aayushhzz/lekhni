// K09 §2, §5 wiring. Connects the UI's ledger to the outbox and the sync engine. The UI calls record() on every
// render: entries not yet in the outbox are appended once (same atomic step as the store write), then a sync runs.
import type { StoredEntry } from "../ledger/types";
import { openIdbStore } from "../store/indexeddb";
import { MemoryStore, TABLES, type Op, type Store, type Table } from "../store/store";
import { NetworkError, SyncEngine, type ServerRecord, type SyncState, type Transport } from "./engine";
import { OutboxWriter, ulid, type LocalChange, type OutboxRow } from "./outbox";
import type { ReplicaRecord } from "./restore";
import { ownerStatus, type OwnerStatus } from "./status";

/** Used when no server is configured (no "lekhni.sync" in localStorage). Every call reports offline, so entries stay pending. */
export const NO_SERVER: Transport = {
  async push(): Promise<{ acked: string[] }> {
    throw new NetworkError("no sync server configured");
  },
  async pull(): Promise<ServerRecord[]> {
    throw new NetworkError("no sync server configured");
  },
};

export interface SyncHook {
  record(entries: StoredEntry[]): void;
  /** Resolves when every queued append and sync pass has finished. Used by tests. */
  flush(): Promise<void>;
  /** Back online: skips the backoff window and sends the outbox now. Also run on the browser's "online" event. */
  wake(): Promise<void>;
  /** K09 §2: queues an upsert for each shop record that differs from the copy this device last wrote (its replica). */
  recordState(records: ReplicaRecord[]): void;
  /**
   * Pulls the server's latest records. Records this device has no copy of are added to its replica without an outbox row,
   * so they are not sent back. Returns the records for the UI to merge. Offline or no server: [].
   */
  pull(): Promise<ServerRecord[]>;
}

/** IndexedDB when the browser has it; otherwise an in-memory store, so the app keeps working (K09 §4). */
export async function openLocalStore(): Promise<Store> {
  try {
    return await openIdbStore("lekhni-sync");
  } catch {
    return new MemoryStore();
  }
}

export async function startSyncHook(opts: {
  store: Store;
  transport?: Transport;
  /** The owner-facing status, and the raw sync state it came from (K17 §3.3 chip wording). */
  onStatus: (s: OwnerStatus, raw: Pick<SyncState, "status" | "pending">) => void;
  now?: () => number;
  listenOnline?: boolean;
  /** K17 §3.3: whether the current ledger still has this outbox row's record. Rows it lacks are not counted as pending. */
  isCurrent?: (row: OutboxRow) => boolean;
}): Promise<SyncHook> {
  const now = opts.now ?? Date.now;
  const { store } = opts;
  const deviceId = await deviceIdOf(store, now);
  const writer = new OutboxWriter(store, deviceId, now);
  const engine = new SyncEngine({ store, transport: opts.transport ?? NO_SERVER, now, isCurrent: opts.isCurrent });

  // Ids already in the local entries table or the outbox. Entries are append-only, so an id seen once is final.
  const known = new Set<string>([
    ...(await store.getAll<{ id: string }>("entries")).map((e) => e.id),
    ...(await store.getAll<OutboxRow>("outbox")).filter((r) => r.table === "entries").map((r) => r.recordId),
  ]);

  let queue: Promise<unknown> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const p = queue.then(task);
    queue = p.catch(() => undefined);
    return p;
  };

  const runSync = async (): Promise<void> => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const s: SyncState = await engine.syncOnce();
    opts.onStatus(ownerStatus(s), s);
    if (s.retryAt !== null) timer = setTimeout(() => void serial(runSync), Math.max(0, s.retryAt - now()));
  };

  // Start with whatever is already pending from an earlier visit.
  void serial(runSync);

  const hook: SyncHook = {
    wake(): Promise<void> {
      engine.wake();
      return serial(runSync);
    },
    record(entries: StoredEntry[]): void {
      const fresh = entries.filter((e) => !known.has(e.id));
      if (fresh.length === 0) return;
      fresh.forEach((e) => known.add(e.id));
      void serial(async () => {
        try {
          for (const e of fresh) await writer.appendEntry(e, e.createdAt);
        } catch {
          // Nothing was written for this batch (one step per entry), so let a later render try again.
          fresh.forEach((e) => known.delete(e.id));
          return;
        }
        await runSync();
      });
    },
    recordState(records: ReplicaRecord[]): void {
      void serial(async () => {
        try {
          const changes: LocalChange[] = [];
          for (const r of records) {
            const cur = await store.get<unknown>(r.table, r.recordId);
            if (JSON.stringify(cur) === JSON.stringify(r.payload)) continue;
            changes.push({
              table: r.table,
              recordId: r.recordId,
              op: "upsert",
              payload: r.payload,
              ops: [{ op: "put", table: r.table, key: r.recordId, value: r.payload }],
            });
          }
          if (changes.length === 0) return;
          await writer.write(changes, new Date(now()).toISOString());
        } catch {
          // Nothing was written for this batch (one step per change), so the next save will compare again.
          return;
        }
        await runSync();
      });
    },
    async pull(): Promise<ServerRecord[]> {
      return serial(async () => {
        let records: ServerRecord[];
        try {
          records = await (opts.transport ?? NO_SERVER).pull();
        } catch {
          return [];
        }
        const ops: Op[] = [];
        for (const r of records) {
          if (!(TABLES as readonly string[]).includes(r.table) || r.table === "outbox") continue;
          const table = r.table as Table;
          if (await store.get(table, r.recordId) !== undefined) continue;
          ops.push({ op: "put", table, key: r.recordId, value: r.payload });
          if (table === "entries") known.add(r.recordId);
        }
        if (ops.length > 0) await store.apply(ops);
        return records;
      });
    },
    flush: () => queue.then(() => undefined),
  };

  if (opts.listenOnline !== false && typeof window !== "undefined") {
    window.addEventListener("online", () => void hook.wake());
  }
  return hook;
}

async function deviceIdOf(store: Store, now: () => number): Promise<string> {
  const saved = await store.get<string>("meta", "deviceId");
  if (saved) return saved;
  const id = ulid(now());
  await store.apply([{ op: "put", table: "meta", key: "deviceId", value: id }]);
  return id;
}
