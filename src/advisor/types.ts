// K23. Pure types for the context-aware Business Advisor.
// Money is integer paise (L1). No customer names or phones ever appear in Fact objects (rule 7).

export type FactKind =
  | "overdue"
  | "cash_shortage"
  | "health_signal"
  | "tax_not_set"
  | "customer_pattern"
  | "item_movement"
  | "no_commitments";

export interface Fact {
  id: string;
  kind: FactKind;
  subject: string;
  values: Record<string, number | string | boolean>;
  evidenceIds: string[];
  causalNote?: boolean;
  dependsOnPromise?: boolean;
}

export interface ContextPack {
  asOf: string;
  facts: Fact[];
  droppedCount: number;
  /** Local lookup only (never serialised to a model). Maps subjectId -> display label. */
  subjectLabels: Record<string, string>;
}

export const SUGGESTION_TYPES = [
  "remind",
  "ask",
  "add_commitment",
  "review_item",
  "collect_phone",
  "info",
] as const;
export type SuggestionType = (typeof SUGGESTION_TYPES)[number];

export const ACTION_OPENS = [
  "k21_draft",
  "k20_question",
  "k22_commitment",
  "item_view",
  "customer_view",
] as const;
export type ActionOpens = (typeof ACTION_OPENS)[number];

export interface AdvisorAction {
  opens: ActionOpens;
  params: Record<string, string>;
}

export interface AdvisorSuggestion {
  id: string;
  type: SuggestionType;
  factIds: string[];
  reason: string;
  action: AdvisorAction;
  priority: number; // 1 (highest) .. 5 (lowest)
  source: "rule" | "model";
}

export interface AdvisorMemory {
  accepted: Record<string, number>;
  dismissed: Record<string, number>;
}

export interface AdvisorResult {
  suggestions: AdvisorSuggestion[];
  totalAvailable: number;
  mode: "model" | "basic";
  modelUsed: string | null;
  droppedByVerifier: number;
}
