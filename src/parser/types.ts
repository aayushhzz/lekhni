// Parser output contract (specs/K04 §1). The parser never returns a guessed field: missing values are null.
export interface ItemPart {
  name: string | null;
  qty: number | null;
  unit: string | null;
  qtyBase?: number;
}

// K04 §4. "low" when the amount was spelled as several combined number words ("dedh sau", "dhai sau").
export type Confidence = "high" | "low";

export type ClarifyReason =
  | "ambiguous_amount"
  | "ambiguous_total_or_per_unit"
  | "two_sales_in_one"
  | "missing_item"
  | "unclear_customer";

export type Command =
  | { intent: "sale"; customer: string | null; items: ItemPart[]; amountPaise: number | null; credit: boolean | null; confidence: Confidence }
  | { intent: "payment"; customer: string | null; amountPaise: number | null; confidence: Confidence }
  | { intent: "query_balance"; customer: string }
  | { intent: "query_daily_total" }
  | { intent: "query_owed_list" }
  | { intent: "undo" }
  | { intent: "correction"; amountPaise: number | null; item?: string }
  | { intent: "yes" }
  | { intent: "no" }
  | { intent: "greeting" }
  | {
      intent: "clarify";
      question: string;
      reason: ClarifyReason;
      partial?: { customer: string | null; credit: boolean | null; amountPaise: number | null; confidence: Confidence };
    }
  | { intent: "unknown"; text: string };
