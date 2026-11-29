# K03 — Data model and ledger

**Goal:** a data model where the khata can always be explained, and where a mistake can be reversed without losing history.
**Depends on:** K02. **Budget:** 2 h. **Blocks:** K04, K05, K07, K09.

## 1. Entities
```ts
type Id = string;                  // ULID: sortable, generated on the device, safe offline (K09)

interface Shop {
  id: Id; name: string; ownerPhone: string;         // ownerPhone is the login (K10)
  taxStatus: "unregistered" | "composition" | "regular";
  gstin: string | null; stateCode: string | null;
  billPrefix: string;                                // e.g. "KB"
  createdAt: string;                                 // ISO-8601
}

interface Customer {
  id: Id; shopId: Id; displayName: string;           // "Sharma ji"
  phone: string | null; phoneConsentAt: string | null; // K11: no phone without consent
  createdAt: string; archived: boolean;
}

interface Item {                                     // the shop's own item table (K02 §5)
  id: Id; shopId: Id; name: string; aliases: string[];  // Hindi and Romanised names
  baseUnit: "g" | "ml" | "pc";
  hsn: string | null; taxRatePercent: number | null;    // null = "tax not set" (L5)
  defaultPricePaise: number | null;
}

interface Bill {
  id: Id; shopId: Id; number: string | null;         // assigned when issued, K02 §6
  fy: string;                                        // "2026-27"
  customerId: Id | null;                             // null = cash to walk-in
  lines: BillLine[]; totalPaise: number;
  status: "draft" | "issued" | "cancelled";
  createdAt: string; issuedAt: string | null;
}
interface BillLine {
  itemId: Id | null; itemName: string;               // itemName kept even if item is later renamed
  qty: number; unit: string; qtyBase: number;        // qtyBase in g, ml or pc (K02 §3)
  unitPricePaise: number; taxRatePercent: number | null;
  taxablePaise: number; taxPaise: number; linePaise: number;
}

interface LedgerEntry {                              // THE khata. Append-only (L2)
  id: Id; shopId: Id; customerId: Id | null;         // null = cash sale (no customer)
  kind: "credit_sale" | "cash_sale" | "payment" | "reversal" | "opening_balance";
  amountPaise: number;                               // see sign rule below
  billId: Id | null; reversesEntryId: Id | null;     // reversal points at the original
  source: "voice" | "text" | "tap" | "import";
  confirmedByUser: boolean;                          // L3: must be true for any money entry
  createdAt: string; deviceId: string;               // for sync (K09)
  note: string | null;
}
```

## 2. Sign rule (the only place the sign is decided)
- `credit_sale`: **+** the bill total (customer owes more).
- `payment`: **−** the amount paid (customer owes less).
- `reversal`: the **opposite** of the entry it reverses, so the sum stays correct.
- `cash_sale`: stores the full bill total and counts in the daily total. It **never** changes a balance, even when a customer is named, and neither does its reversal (review fix, 29 Nov).
- `opening_balance`: the amount the customer already owed when the shop started using the app. **+** or **−** as above.
- Balance of a customer = sum of `amountPaise` over that customer's entries. **Balance is never stored.** It's always computed (see invariant I3, evals/invariants).

## 3. Undo and corrections
- **Undo** creates a `reversal` entry that points to the original (`reversesEntryId`). The original stays. Both show in the history with their reason.
- An entry can be reversed **once**. A second reversal is refused.
- **Correction** (for example "nahi, 110 rupaye") is a reversal of the wrong entry followed by a new correct entry. Both are linked by `note`. This is the same mechanism as undo, so there is one code path to test.
- Entries older than the financial year that was closed (K02 §6) cannot be reversed. The app offers a new entry with a note instead. **Not built yet**: closing a year needs its own spec.

## 4. Bills and ledger in one transaction
- Issuing a bill writes, in one local transaction: the bill with its number, the `credit_sale` or `cash_sale` entry, and nothing else. If any step fails, nothing is written.
- A bill's own entry cannot be reversed directly (I8). Undo goes through cancellation. Cancelling a bill writes a `reversal` entry for its ledger entry, and sets the bill's status to `cancelled`. The bill number is not freed.

## 5. Storage
- Local: IndexedDB through a small wrapper (`src/store/`). Tables: shops, customers, items, bills, entries, outbox (K09).
- Ids are generated on the device (ULID), so an entry created offline has a stable id on sync.
- Money columns are integers. No column ever stores a formatted string.

## 6. Checks (in `src/ledger/*.test.ts`)
- Balance of a customer after: a credit sale of ₹120, then a payment of ₹50 (balance ₹70), then a reversal of the payment (balance back to ₹120). Derived, not stored. (The earlier ₹170 was an arithmetic error.)
- Reversing the same entry twice is refused.
- Issuing a bill and failing mid-write leaves no bill and no entry.
- A cash sale never changes any balance.
- Every entry has `confirmedByUser: true` when `kind` is a money kind (I6, see K13).
