// The intent interpreter. Parser path first (deterministic, no key); the AI interpreter is asked only when the
// deterministic parser understands nothing (parse() returns unknown). Every candidate passes the gate.
import { parseVoiceControl, type VoiceAction, type VoiceCustomerRef } from "../ai/voiceNav";
import { parse } from "../parser/parse";
import { gate } from "./gate";
import { matchNavigation, matchQuery } from "./synonyms";
import { AI_ACTION_NAMES, type ActionName, type Proposal } from "./types";

const MONEY_WORD = /[0-9०-९]|rupaye|rupees?|rs\b|paise|kilo|kg|litre|packet|udhaar|nakad|cash|diye|mile|likh|रुपये|रुपए|पैसे|उधार/i;

/**
 * True when the K04 parser owns the utterance (money, corrections, yes/no, undo, queries). A clarify counts only when
 * the text has a number or money word: "khol do" parses as a quantity "2" and must still reach the model.
 */
export function parserOwns(text: string): boolean {
  const r = parse(text);
  if (r.intent === "unknown") return false;
  if (r.intent === "clarify") return MONEY_WORD.test(text);
  return true;
}

/** Anything that proposes an action label for an utterance the parser does not understand. Implemented by ai.ts. */
export interface AiInterpreter {
  propose(text: string, actions: readonly ActionName[]): Promise<unknown>;
}

const fromVoice = (v: VoiceAction): Proposal => ({
  action: v.type,
  confidence: 1,
  source: "parser",
  voice: v,
  ...(v.type === "navigate" ? { view: v.view } : {}),
});

/**
 * The deterministic path, synchronous. Order: app-control and navigation (voiceNav), then screen synonyms, then query
 * synonyms. Returns null when nothing is proposed; the engine then runs its own K04/K05 parse on the text.
 */
export function parserProposal(text: string, customers: readonly VoiceCustomerRef[]): Proposal | null {
  const voice = parseVoiceControl(text, customers);
  let candidate: unknown = null;
  if (voice) {
    candidate = fromVoice(voice);
  } else {
    const view = matchNavigation(text);
    if (view) {
      candidate = { action: "navigate", view, confidence: 1, source: "parser", voice: { type: "navigate", view } };
    } else {
      const query = matchQuery(text);
      if (query) candidate = { action: query, confidence: 1, source: "parser", command: { intent: query } };
    }
  }
  if (candidate === null) return null;
  const r = gate(candidate, { mode: "propose" });
  return r.ok ? r.proposal : null;
}

/**
 * Full interpretation. The AI is consulted only when the parser has no intent at all, and only when one is supplied
 * (the caller supplies one only when a key is configured). Its answer is rebuilt from the allowed fields only,
 * so any extra field it sends (amounts, customer ids, confirmedByUser) is dropped before the gate.
 */
export async function interpret(text: string, customers: readonly VoiceCustomerRef[], ai: AiInterpreter | null): Promise<Proposal | null> {
  const fromParser = parserProposal(text, customers);
  if (fromParser) return fromParser;
  if (ai === null || parserOwns(text)) return null;
  return aiProposal(text, ai);
}

/**
 * The model's gated label for an utterance. Returns null on any failure, refusal or timeout, so the caller falls back
 * to the deterministic path. The caller is responsible for only calling this when the parser does not own the text.
 */
export async function aiProposal(text: string, ai: AiInterpreter): Promise<Proposal | null> {
  let raw: unknown;
  try {
    raw = await ai.propose(text, AI_ACTION_NAMES);
  } catch {
    return null; // a provider failure is not an error the shopkeeper sees; the engine's own reply stands
  }
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const candidate = {
    action: r.action,
    confidence: r.confidence,
    source: "ai",
    ...(typeof r.view === "string" ? { view: r.view } : {}),
  };
  const result = gate(candidate, { mode: "propose", utterance: text });
  return result.ok ? result.proposal : null;
}
