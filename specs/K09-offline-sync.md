# K09 — Offline-first and sync

**Goal:** the shop keeps recording sales when the internet drops, and two phones in one shop never lose each other's entries.
**Depends on:** K03. **Budget:** 3 h. **Blocks:** K12 (pilot with real network conditions).

## 1. Rule
The device is the source of truth for everything it has written. The server is a copy that makes sharing possible between devices and provides backup. Nothing that is written offline is ever lost, and nothing is overwritten silently.

## 2. Outbox
- Every local write (entry, bill, customer, item, shop setting) is appended to an **outbox** in the same local transaction as the change (K03 §5).
- The outbox row: `{ id, table, recordId, op: "upsert" | "append", payload, deviceId, createdAt, attempts, lastError }`.
- Sync sends outbox rows in order when online. The server accepts a row once (idempotent by row id), and returns ack. Only acked rows leave the outbox.
- Backoff on failure: 2 s, 4 s, … up to 5 minutes. No loop tighter than that.

## 3. Conflict rules
- **Ledger entries are append-only**, so they never conflict. Two phones adding entries merge by union.
- **Customers and items** (mutable records): last-write-wins by `updatedAt` **plus** the field-level list of changes, shown to the owner as a "changed on another phone" notice. Phone number changes always ask for confirmation.
- **Bill numbers** are assigned by the server on sync when the device is online. Offline, the device issues a **provisional** number (`KB/2026-27/P-<deviceCode>-<n>`), and the final gapless number is assigned in order at sync (K02 §6). The bill shows "provisional" until synced, and it can't be shared as final until it has a final number.
- If two devices issued bills offline with the same final number slot (not possible with the provisional scheme, but tested), the later one is moved to the next free number, and the owner is told.

## 4. Storage and limits
- IndexedDB with a schema version. Migrations are tested.
- Storage request on first use (persistent storage). If denied, the app warns the owner and keeps working, with a backup prompt every week.
- A **backup export** (JSON file, the owner keeps it on the phone or sends it to themselves) is available from the Setup screen.

## 5. Sync status for the owner
- A single indicator: "Sab save ho gaya" (all saved, synced) · "Offline — N entries pending" · "Sync error, retry". No technical terms.

## 6. Server (minimal)
- Auth-protected API that accepts outbox batches, stores rows per shop, and serves a snapshot for a new device.
- Stores only the shop's own data. Phone numbers are stored encrypted at rest (K11).

## 7. Checks
- `src/sync/*.test.ts` with a fake server and a fake network:
  - an entry written offline appears on the server after reconnect, exactly once, even when the first ack is lost (retry);
  - two devices append entries offline; after sync both have the union with no duplicates;
  - a provisional bill number is replaced by a final number in order;
  - a failed batch leaves the outbox intact.
- Browser pane: go offline (devtools), record 3 sales, go online, and see "Sab save ho gaya" with the entries on the server.
