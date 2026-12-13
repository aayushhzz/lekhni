// K09 §2–3. Sends outbox rows in order, removes only the acked prefix, and backs off on failure.
// The engine never sees the browser or a real server: it talks to a Transport and reads time from `now`.
import type { OutboxRow } from "./outbox";
import type { Store } from "../store/store";

/** The request never got a usable answer (offline, dropped connection). */
export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NetworkError";
  }
}

/** The server answered with an error status. */
export class ServerError extends Error {
  constructor(readonly status: number) {
    super(`server ${status}`);
    this.name = "ServerError";
  }
}

/** What goes over the wire: the outbox row without local bookkeeping. */
export interface PushRow {
  id: string;
  table: string;
  recordId: string;
  op: "upsert" | "append";
  payload: unknown;
  deviceId: string;
  createdAt: string;
}

export interface ServerRecord {
  table: string;
  recordId: string;
  payload: unknown;
}

export interface Transport {
  /** Returns the ids the server has stored. Storing the same id twice is a no-op on the server. */
  push(rows: PushRow[]): Promise<{ acked: string[] }>;
  pull(): Promise<ServerRecord[]>;
}

/** K09 §2: 2 s, 4 s, 8 s … capped at 5 minutes. `attempts` counts failures so far (1 = first failure). */
export function backoffMs(attempts: number): number {
  if (attempts < 1) return 0;
  return Math.min(2000 * 2 ** (attempts - 1), 5 * 60 * 1000);
}

export type SyncStatus = "idle" | "syncing" | "offline" | "error";

export interface SyncState {
  status: SyncStatus;
  pending: number;
  lastError: string | null;
  retryAt: number | null;
}

export interface EngineOptions {
  store: Store;
  transport: Transport;
  now: () => number;
  batchSize?: number;
  /** K17 §3.3: only rows the current ledger still has count as pending. Rows are never removed by this. */
  isCurrent?: (row: OutboxRow) => boolean;
}

export class SyncEngine {
  private state: SyncState = { status: "idle", pending: 0, lastError: null, retryAt: null };
  private readonly batchSize: number;

  constructor(private readonly opts: EngineOptions) {
    this.batchSize = opts.batchSize ?? 50;
  }

  current(): SyncState {
    return { ...this.state };
  }

  /** A "back online" signal is a new fact, so drop the backoff window and let the next pass send at once. */
  wake(): void {
    this.state = { ...this.state, retryAt: null };
  }

  /**
   * Sends outbox rows until the outbox is empty or a batch fails. A failed batch is left in the outbox
   * unchanged except for `attempts` and `lastError`. Returns the state afterwards.
   */
  async syncOnce(): Promise<SyncState> {
    for (;;) {
      const rows = await this.opts.store.getAll<OutboxRow>("outbox");
      this.state = { ...this.state, pending: this.countCurrent(rows) };
      if (rows.length === 0) {
        this.state = { status: "idle", pending: 0, lastError: null, retryAt: null };
        return this.current();
      }
      if (this.state.retryAt !== null && this.opts.now() < this.state.retryAt) return this.current();

      const batch = rows.slice(0, this.batchSize);
      this.state = { ...this.state, status: "syncing" };
      let acked: Set<string>;
      try {
        const res = await this.opts.transport.push(batch.map(toPushRow));
        acked = new Set(res.acked);
      } catch (e) {
        await this.fail(batch, e);
        return this.current();
      }

      // Remove only the leading run of acked rows. A gap means the server skipped a row, so later rows must wait.
      const prefix: string[] = [];
      for (const row of batch) {
        if (!acked.has(row.id)) break;
        prefix.push(row.id);
      }
      if (prefix.length > 0) {
        await this.opts.store.apply(prefix.map((key) => ({ op: "delete" as const, table: "outbox" as const, key })));
      }
      if (prefix.length < batch.length) {
        await this.fail(batch.slice(prefix.length), new Error("row not acked"));
        return this.current();
      }
      this.state = { ...this.state, retryAt: null, lastError: null };
    }
  }

  /** Pulls the server's ledger entries and adds the ones this device lacks (union by id, no outbox write). */
  async pullEntries(): Promise<number> {
    const records = await this.opts.transport.pull();
    const have = new Set((await this.opts.store.getAll<{ id: string }>("entries")).map((e) => e.id));
    const ops = records
      .filter((r) => r.table === "entries" && !have.has(r.recordId))
      .map((r) => ({ op: "put" as const, table: "entries" as const, key: r.recordId, value: r.payload }));
    if (ops.length > 0) await this.opts.store.apply(ops);
    return ops.length;
  }

  // shortcut: a row whose record the ledger no longer has (storage cleared) is still sent, but not counted as pending.
  private countCurrent(rows: OutboxRow[]): number {
    return this.opts.isCurrent ? rows.filter(this.opts.isCurrent).length : rows.length;
  }

  private async fail(rows: OutboxRow[], e: unknown): Promise<void> {
    const offline = e instanceof NetworkError;
    const message = e instanceof ServerError ? `server ${e.status}` : offline ? "offline" : "sync failed";
    const bumped = rows.map((r) => ({ ...r, attempts: r.attempts + 1, lastError: message }));
    await this.opts.store.apply(bumped.map((value) => ({ op: "put" as const, table: "outbox" as const, key: value.id, value })));
    const attempts = bumped[0].attempts;
    this.state = {
      status: offline ? "offline" : "error",
      pending: this.countCurrent(await this.opts.store.getAll<OutboxRow>("outbox")),
      lastError: message,
      retryAt: this.opts.now() + backoffMs(attempts),
    };
  }
}

function toPushRow(r: OutboxRow): PushRow {
  return { id: r.id, table: r.table, recordId: r.recordId, op: r.op, payload: r.payload, deviceId: r.deviceId, createdAt: r.createdAt };
}
