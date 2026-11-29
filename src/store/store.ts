// K09 §4, K03 §5. Local store behind a small wrapper. The IndexedDB adapter (indexeddb.ts) and this in-memory
// one share one contract, so the sync code and its tests never touch the browser.

export const TABLES = ["entries", "bills", "customers", "items", "outbox", "meta"] as const;
export type Table = (typeof TABLES)[number];

export type Op =
  | { op: "put"; table: Table; key: string; value: unknown }
  | { op: "delete"; table: Table; key: string };

export interface Store {
  get<T>(table: Table, key: string): Promise<T | undefined>;
  /** All values in the table, ordered by key. */
  getAll<T>(table: Table): Promise<T[]>;
  /** All ops or none: a failing op leaves every table unchanged. */
  apply(ops: Op[]): Promise<void>;
}

export class StoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoreError";
  }
}

export function assertKnownTables(ops: Op[]): void {
  for (const o of ops) {
    if (!(TABLES as readonly string[]).includes(o.table)) throw new StoreError(`unknown table ${o.table}`);
    if (typeof o.key !== "string" || o.key === "") throw new StoreError(`empty key in ${o.table}`);
  }
}

/** In-memory store for tests and for running without IndexedDB. Values are copied, as IndexedDB copies them. */
export class MemoryStore implements Store {
  private readonly tables = new Map<Table, Map<string, unknown>>(TABLES.map((t) => [t, new Map<string, unknown>()]));

  async get<T>(table: Table, key: string): Promise<T | undefined> {
    const v = this.tables.get(table)?.get(key);
    return v === undefined ? undefined : (structuredClone(v) as T);
  }

  async getAll<T>(table: Table): Promise<T[]> {
    const m = this.tables.get(table);
    if (!m) throw new StoreError(`unknown table ${table}`);
    return [...m.keys()].sort().map((k) => structuredClone(m.get(k)) as T);
  }

  async apply(ops: Op[]): Promise<void> {
    assertKnownTables(ops);
    // Validation is done above; the commit below is synchronous, so no other write can interleave.
    for (const o of ops) {
      const m = this.tables.get(o.table)!;
      if (o.op === "put") m.set(o.key, structuredClone(o.value));
      else m.delete(o.key);
    }
  }
}
