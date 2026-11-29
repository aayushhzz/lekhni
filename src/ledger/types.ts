// K03 §1. Stored shapes. The invariant checks (invariants.ts) work on the core fields of these.
import type { LedgerEntry as CoreEntry } from "./invariants";

export interface StoredEntry extends CoreEntry {
  shopId: string;
  billId: string | null;
  createdAt: string;   // ISO-8601, passed in (pure functions never read the clock)
  source: "voice" | "text" | "tap" | "import";
  note: string | null;
}

export interface BillLine {
  itemName: string;
  qty: number;
  unit: string;
  qtyBase: number;       // integer base units (g, ml or pc)
  perUnitBase: number;   // base units in one sold unit (1000 for kg)
  unitPricePaise: number;
  taxRatePercent: number | null;
  taxablePaise: number;
  taxPaise: number;
  linePaise: number;
  /** true when unitPricePaise is an MRP that includes tax (K14 §2). Absent or false = tax added on top. */
  priceIncludesTax?: boolean;
}

export interface Bill {
  id: string;
  shopId: string;
  fy: string;                    // "2026-27", must match createdAt (K02 §6)
  number: string;                // PREFIX/FY/NNNN, assigned when issued
  customerId: string | null;
  lines: BillLine[];
  totalPaise: number;
  entryId: string;               // the ledger entry this bill created
  status: "issued" | "cancelled"; // a cancelled bill keeps its number
  cancelReason: string | null;
  createdAt: string;
}

export interface LedgerState {
  entries: StoredEntry[];
  bills: Bill[];
}
