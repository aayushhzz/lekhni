// K05. Engine state and shapes. The engine is pure: time (`Ctx.now`, `Ctx.nowMs`) and ids (`Ctx.newId`) come in.
import type { BillLine, LedgerState } from "../ledger/types";
import type { Command } from "../parser/types";

export type Lang = "hi" | "hinglish" | "en";

export type TaxStatus = "unregistered" | "composition" | "regular";

export interface Shop {
  id: string;
  prefix: string;
  taxStatus?: TaxStatus;
  lastBriefingDate?: string | null; // K19 §6: IST day whose morning briefing was shown on first open
}

export interface Customer {
  id: string;
  name: string;
  phoneLast4: string | null; // only to tell two customers apart (C3); the full number is never kept here
  lastVisit: string | null;  // YYYY-MM-DD
  aliases?: string[];        // spoken variants; matched like the name (K16 §5)
}

export interface Item {
  name: string;
  aliases: string[];
  unit: string;                   // canonical unit, e.g. "kg"
  taxRatePercent: number | null;  // null = tax not set (L5)
  defaultPaise: number | null;    // price per sold unit, if the shop set one
  hsn?: string | null;            // from the shop's item table only (L5); printed on bills
}

/** A sale being assembled. Nothing here is saved. */
export interface Draft {
  customerId: string | null;
  customerName: string | null;
  credit: boolean;
  itemName: string;
  qty: number | null;
  unit: string | null;
  amountPaise: number | null;
  low: boolean;
  replaces: { billId: string } | null; // set when correcting a saved sale
}

/** What to do once the customer is known. */
export type Cont =
  | { kind: "sale"; draft: Draft }
  | { kind: "payment"; customerId: string | null; customerName: string | null; amountPaise: number; low: boolean; replaces: { entryId: string } | null };

/** A proposed ledger write. Its totals are computed once here and passed through (S4). */
export type Write =
  | { kind: "sale"; customerId: string | null; customerName: string | null; credit: boolean; lines: BillLine[]; totalPaise: number; replaces: { billId: string } | null; low: boolean }
  | { kind: "payment"; customerId: string; customerName: string; amountPaise: number; replaces: { entryId: string } | null; low: boolean }
  | { kind: "undo"; entryId: string; billId: string | null; customerName: string | null; amountPaise: number; label: "credit" | "cash" | "payment"; low: boolean };

export type PendingBody =
  | { kind: "confirm"; write: Write }
  | { kind: "ask_credit"; draft: Draft }
  | { kind: "pick_customer"; candidates: string[]; cont: Cont }
  | { kind: "new_customer"; name: string; cont: Cont; onNo: "cancel" | "cash" }
  | { kind: "new_item"; draft: Draft }
  | { kind: "ask_unit"; draft: Draft; usual: string }
  | { kind: "ask_amount"; draft: Draft }
  | { kind: "ask_item"; customer: string | null; credit: boolean | null; amountPaise: number | null; low: boolean };

/** A question or read-back waiting for an answer. Expires 10 minutes after the last reply (S5). */
export type Pending = PendingBody & { prompt: string; asOfMs: number };

export interface Session {
  lang: Lang;
  shop: Shop;
  customers: Customer[];
  items: Item[];
  ledger: LedgerState;
  pending: Pending | null;
}

export interface Ctx {
  now: string;   // ISO-8601 with offset, e.g. "2026-11-29T10:00:00+05:30"
  nowMs: number;
  newId: () => string;
}

export type Outcome =
  | "saved" | "readback" | "asked" | "clarify" | "ambiguous" | "cancelled" | "info" | "expired" | "refused";

export interface Step {
  session: Session;
  reply: string;
  outcome: Outcome;
  readbackTotalPaise: number | null;
  savedAmountPaise: number | null;
}

export interface Turn extends Step {
  intent: Command["intent"];
  expiredPending: boolean;
}

export const TEN_MINUTES_MS = 10 * 60 * 1000;
