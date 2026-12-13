// Intent layer contracts. Any utterance (parser or AI) becomes a Proposal from the fixed ACTIONS list below.
// A Proposal is never executed directly: gate.ts checks it, then the engine runs it (money always goes through read-back).
import type { Command } from "../parser/types";
import type { VoiceAction, VoiceView } from "../ai/voiceNav";

/** Screens the app has. A navigate proposal to anything else is refused (gate: unknown_screen). */
export const SCREENS: readonly VoiceView[] = ["home", "khata", "bills", "today", "setup", "talk"];

/** The fixed action list. Anything not in this list is refused, whoever proposed it. */
export const ACTIONS = [
  "navigate", "open_customer", "go_back",
  "set_voice", "set_theme", "set_lang", "set_continuous", "load_demo", "share_last_bill",
  "read_screen", "filter_khata", "pick_item", "stop_speaking",
  "customer_bill", "customer_payment", "customer_statement", "bill_pdf", "bill_copy", "bill_upi", "setup_reset",
  "sale", "payment", "query_balance", "query_daily_total", "query_owed_list", "undo", "approve", "cancel",
] as const;
export type ActionName = (typeof ACTIONS)[number];

/** The only actions the AI is shown and may propose. App-control words stay with the deterministic parser. */
export const AI_ACTION_NAMES: readonly ActionName[] = [
  "navigate", "sale", "payment", "query_balance", "query_daily_total", "query_owed_list", "undo", "approve", "cancel",
];

/** Actions that write to the ledger or change a pending write. They always go through read-back (CLAUDE.md rule 3). */
export const MONEY_ACTIONS: ReadonlySet<ActionName> = new Set<ActionName>(["sale", "payment", "undo", "approve"]);

/** The engine command each non-navigation action stands for. Used to check that a proposal matches what was said. */
export const ACTION_INTENT: Partial<Record<ActionName, Command["intent"]>> = {
  sale: "sale",
  payment: "payment",
  query_balance: "query_balance",
  query_daily_total: "query_daily_total",
  query_owed_list: "query_owed_list",
  undo: "undo",
  approve: "yes",
  cancel: "no",
};

export interface Proposal {
  action: ActionName;
  /** 0–1. Deterministic synonym matches are 1; AI proposals carry their own number. Below CONFIDENCE_MIN is refused. */
  confidence: number;
  source: "parser" | "ai";
  /** navigate: the screen to open. */
  view?: VoiceView;
  /** parser only: the existing app-control action (set_voice, open_customer, ...) that the bar runs. */
  voice?: VoiceAction;
  /** parser only: the engine command for query and undo actions that have no fixed parse path. */
  command?: Command;
  /** Must never be true on a proposal. Only the engine's read-back sets confirmation. */
  confirmedByUser?: boolean;
}
