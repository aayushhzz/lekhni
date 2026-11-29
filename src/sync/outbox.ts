// K09 §2. Every local write goes through OutboxWriter, which puts the change and its outbox rows in ONE store.apply,
// so a record can never exist without its outbox row (or the reverse).
import type { Op, Store, Table } from "../store/store";

export interface OutboxRow {
  id: string;                 // sortable; also the server's idempotency key
  table: Table;
  recordId: string;
  op: "upsert" | "append";
  payload: unknown;
  deviceId: string;
  createdAt: string;          // ISO-8601, passed in
  attempts: number;
  lastError: string | null;
}

export interface LocalChange {
  table: Table;
  recordId: string;
  op: "upsert" | "append";
  payload: unknown;
  /** The record write(s) that make the change, e.g. put the entry into `entries`. */
  ops: Op[];
}

/**
 * Row ids are unique across devices (the device id is part of the key), and within one device they sort in write
 * order (clock, then counter). Two devices with the same clock reading must not produce the same id.
 */
export class RowIds {
  private seq = 0;
  constructor(
    private readonly deviceId: string,
    private readonly now: () => number,
  ) {}
  next(): string {
    this.seq += 1;
    return `${String(this.now()).padStart(15, "0")}-${this.deviceId}-${String(this.seq).padStart(9, "0")}`;
  }
}

// shortcut: counter restarts at 0 after a reload; the clock prefix keeps order unless the device clock goes back.

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** ULID-style id (48-bit time + 80 random bits, Crockford base32). Generated on the device, so offline ids are stable. */
export function ulid(nowMs: number, randomBytes: (n: number) => Uint8Array = defaultRandom): string {
  let t = "";
  let time = nowMs;
  for (let i = 0; i < 10; i++) {
    t = CROCKFORD[time % 32] + t;
    time = Math.floor(time / 32);
  }
  let r = "";
  for (const b of randomBytes(10)) {
    r += CROCKFORD[b & 31] + CROCKFORD[(b >> 5) & 31];
  }
  return (t + r).slice(0, 26);
}

function defaultRandom(n: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

export class OutboxWriter {
  private readonly rowIds: RowIds;

  constructor(
    private readonly store: Store,
    private readonly deviceId: string,
    now: () => number,
  ) {
    this.rowIds = new RowIds(deviceId, now);
  }

  /** One atomic step: the change's ops and one outbox row per change. Throws and writes nothing if any op fails. */
  async write(changes: LocalChange[], createdAt: string): Promise<void> {
    const ops: Op[] = [];
    for (const c of changes) {
      ops.push(...c.ops);
      const row: OutboxRow = {
        id: this.rowIds.next(),
        table: c.table,
        recordId: c.recordId,
        op: c.op,
        payload: c.payload,
        deviceId: this.deviceId,
        createdAt,
        attempts: 0,
        lastError: null,
      };
      ops.push({ op: "put", table: "outbox", key: row.id, value: row });
    }
    await this.store.apply(ops);
  }

  /** Records a new ledger entry (append-only, K03 §2). */
  appendEntry(entry: { id: string }, createdAt: string): Promise<void> {
    return this.write(
      [
        {
          table: "entries",
          recordId: entry.id,
          op: "append",
          payload: entry,
          ops: [{ op: "put", table: "entries", key: entry.id, value: entry }],
        },
      ],
      createdAt,
    );
  }

  pending(): Promise<OutboxRow[]> {
    return this.store.getAll<OutboxRow>("outbox");
  }
}
