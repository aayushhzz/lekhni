// The action gate (intent layer). Deterministic and pure. Every proposal, from the parser or the AI, passes here every time.
// It refuses and never repairs: an unknown action, a missing field, a screen that does not exist, a low-confidence
// proposal, a money write without read-back, or a proposal that claims the user already confirmed.
// Refusal reasons are fixed codes. They never contain the utterance, a name or an amount (privacy rule 7).
import { parse } from "../parser/parse";
import { ACTION_INTENT, ACTIONS, MONEY_ACTIONS, SCREENS, type ActionName, type Proposal } from "./types";

export const CONFIDENCE_MIN = 0.8;

export type GateReason =
  | "bad_shape"
  | "unknown_action"
  | "wrong_source"
  | "missing_field"
  | "unknown_screen"
  | "low_confidence"
  | "claims_confirmation"
  | "money_write_needs_readback"
  | "action_mismatch";

export type GateResult = { ok: true; proposal: Proposal } | { ok: false; reason: GateReason };

export interface GateOptions {
  /** "propose": route to the engine, which reads back. "write": a direct ledger write (only after read-back). */
  mode: "propose" | "write";
  /** Set only by the engine after the shopkeeper said yes to a read-back. */
  readBackConfirmed?: boolean;
  /** The text the shopkeeper said. An AI proposal is checked against what the deterministic parser makes of it. */
  utterance?: string;
}

const ACTION_SET: ReadonlySet<string> = new Set<string>(ACTIONS);
/** The AI may propose only these. Screens, customers, voice settings and sharing come from the deterministic parser. */
const AI_ACTIONS: ReadonlySet<ActionName> = new Set<ActionName>(["navigate", ...(Object.keys(ACTION_INTENT) as ActionName[])]);
/** Words for screens the app does not have. An AI navigation that names one of these is refused. */
const UNSUPPORTED_SCREEN = /\b(payments?|reports?|admin|analytics|inventory|stock|suppliers?|purchases?|kharid|bhugtan|रिपोर्ट|पेमेंट)\b/i;

/** Queries that only read the ledger. The AI may label these from paraphrases the parser misses. */
const READ_ONLY_AI: ReadonlySet<ActionName> = new Set<ActionName>(["query_daily_total", "query_owed_list"]);

const refuse = (reason: GateReason): GateResult => ({ ok: false, reason });

export function gate(raw: unknown, opts: GateOptions): GateResult {
  if (typeof raw !== "object" || raw === null) return refuse("bad_shape");
  const p = raw as Partial<Proposal>;
  if (typeof p.action !== "string" || !ACTION_SET.has(p.action)) return refuse("unknown_action");
  const action = p.action as ActionName;
  if (typeof p.confidence !== "number" || !Number.isFinite(p.confidence)) return refuse("bad_shape");
  if (p.source !== "parser" && p.source !== "ai") return refuse("bad_shape");
  if (p.confirmedByUser === true) return refuse("claims_confirmation");
  if (p.confidence < CONFIDENCE_MIN) return refuse("low_confidence");
  if (p.source === "ai" && !AI_ACTIONS.has(action)) return refuse("wrong_source");
  const proposal = p as Proposal;

  if (action === "navigate") {
    if (typeof p.view !== "string") return refuse("missing_field");
    if (!SCREENS.includes(p.view)) return refuse("unknown_screen");
    // An AI answer for a screen the app does not have (payments, reports, admin) is refused, whatever view it picked.
    if (p.source === "ai" && opts.utterance !== undefined && UNSUPPORTED_SCREEN.test(opts.utterance)) return refuse("unknown_screen");
    return { ok: true, proposal };
  }

  const intent = ACTION_INTENT[action];
  if (intent !== undefined) {
    if (MONEY_ACTIONS.has(action) && opts.mode === "write" && opts.readBackConfirmed !== true) {
      return refuse("money_write_needs_readback");
    }
    if (p.source === "ai") {
      // Read-only queries cannot write, so the AI may label them freely. Money and balance need the parser to agree.
      if (READ_ONLY_AI.has(action)) return { ok: true, proposal };
      if (typeof opts.utterance !== "string" || parse(opts.utterance).intent !== intent) return refuse("action_mismatch");
    } else if (p.command?.intent !== intent) {
      return refuse("action_mismatch");
    }
    return { ok: true, proposal };
  }

  // App-control actions from the deterministic parser: the bar runs the attached VoiceAction.
  const v = p.voice;
  if (p.source !== "parser" || !v || v.type !== action) return refuse("action_mismatch");
  if (v.type === "open_customer" && !v.customerId) return refuse("missing_field");
  return { ok: true, proposal };
}
