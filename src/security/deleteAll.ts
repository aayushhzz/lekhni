// K11 §3. "Delete all my data" on this device. Owner only (roles.ts). Clears the app's own local keys and its
// IndexedDB stores. Other apps on the same origin are left alone: only keys under this app's prefixes are removed.
// The caller must pass `confirmedByUser: true`; the type makes any other value a compile error.
import { authorize } from "../auth/roles";
import type { Actor } from "../auth/writes";

/** This app's own key prefixes: localStorage "lekhni.v1", "lekhni.draft", ...; IndexedDB "lekhni-sync". */
export const APP_KEY_PREFIXES = ["lekhni.", "lekhni-"] as const;

export function isAppKey(key: string): boolean {
  return key === "lekhni" || APP_KEY_PREFIXES.some((p) => key.startsWith(p));
}

/** The part of localStorage this needs: list keys, remove one. */
export interface KeyValueStore {
  keys(): string[];
  removeItem(key: string): void;
}

export function localStorageAdapter(ls: Storage): KeyValueStore {
  return {
    keys: () => Array.from({ length: ls.length }, (_, i) => ls.key(i)).filter((k): k is string => k !== null),
    removeItem: (k) => ls.removeItem(k),
  };
}

export interface DeleteConfirmation {
  confirmedByUser: true;
}

export interface DeleteAllResult {
  removedKeys: string[];
}

/**
 * Wipes the databases first, then the local keys. If the wipe fails, the keys stay, so the owner can try again.
 */
export async function deleteAllMyData(
  actor: Actor,
  confirm: DeleteConfirmation,
  local: KeyValueStore,
  wipeDatabases: () => Promise<void>,
): Promise<DeleteAllResult> {
  authorize(actor.role, "data.delete_all");
  if (confirm?.confirmedByUser !== true) throw new Error("delete-all needs the owner's confirmation");
  await wipeDatabases();
  const removedKeys = local.keys().filter(isAppKey);
  for (const k of removedKeys) local.removeItem(k);
  return { removedKeys };
}
