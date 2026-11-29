// K09 §4. IndexedDB adapter behind the Store contract (store.ts). Schema changes are appended to MIGRATIONS;
// a database opened at an older version runs only the missing steps.
// shortcut: not exercised by the Node test suite (no IndexedDB in Node). Checked by hand in the browser only.
import { assertKnownTables, StoreError, TABLES, type Op, type Store, type Table } from "./store";

export const MIGRATIONS: ((db: IDBDatabase) => void)[] = [
  (db) => {
    for (const t of TABLES) db.createObjectStore(t);
  },
];

export const SCHEMA_VERSION = MIGRATIONS.length;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new StoreError("indexeddb request failed"));
  });
}

export function openIdbStore(name: string): Promise<Store> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new StoreError("indexeddb unavailable"));
    const open = indexedDB.open(name, SCHEMA_VERSION);
    open.onupgradeneeded = (ev) => {
      for (let v = ev.oldVersion; v < SCHEMA_VERSION; v++) MIGRATIONS[v](open.result);
    };
    open.onsuccess = () => resolve(new IdbStore(open.result));
    open.onerror = () => reject(open.error ?? new StoreError("open failed"));
    open.onblocked = () => reject(new StoreError("database blocked by another tab"));
  });
}

class IdbStore implements Store {
  constructor(private readonly db: IDBDatabase) {}

  async get<T>(table: Table, key: string): Promise<T | undefined> {
    const tx = this.db.transaction(table, "readonly");
    return (await req(tx.objectStore(table).get(key))) as T | undefined;
  }

  async getAll<T>(table: Table): Promise<T[]> {
    const tx = this.db.transaction(table, "readonly");
    return (await req(tx.objectStore(table).getAll())) as T[];
  }

  apply(ops: Op[]): Promise<void> {
    assertKnownTables(ops);
    const names = [...new Set(ops.map((o) => o.table))];
    const tx = this.db.transaction(names, "readwrite");
    for (const o of ops) {
      const s = tx.objectStore(o.table);
      if (o.op === "put") s.put(o.value, o.key);
      else s.delete(o.key);
    }
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new StoreError("write failed"));
      tx.onabort = () => reject(tx.error ?? new StoreError("write aborted"));
    });
  }
}
