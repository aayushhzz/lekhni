// The optional AI interpreter. OFF by default: it exists only when the server environment holds a key AND a transport
// has been supplied. No key is written in this code, and no provider is chosen here (that is a decision for the owner).
// The AI only names an action from the fixed list. It never supplies amounts, customers or confirmations; the gate
// and the deterministic parser check every answer.
import type { ActionName } from "./types";
import type { AiInterpreter } from "./interpret";

/** The environment variable that turns on a hosted provider. Its value is never read by this module beyond presence. */
export const AI_KEY_ENV = "LEKHNI_INTERPRETER_KEY";
/** "ollama" turns on the local model (loopback only, no key). Anything else, or unset, leaves the AI off. */
export const AI_PROVIDER_ENV = "LEKHNI_INTERPRETER";

export interface AiTransport {
  /** One call to the provider. The provider implementation lives outside this module. */
  complete(system: string, user: string): Promise<string>;
}

export function systemPrompt(actions: readonly ActionName[]): string {
  return [
    "You label a shopkeeper's utterance (Hindi, Hinglish or English) with exactly one action from the list.",
    `Actions: ${actions.join(", ")}.`,
    "navigate: the shopkeeper wants to OPEN a screen. Then set view to one of:",
    "  khata = customer ledger / udhaar book; bills = bill list; today = today's sales screen or daybook (roznama);",
    "  home = home screen; setup = shop settings.",
    "  examples: 'parchi' or 'bill list' = bills; 'book' or 'sabka hisaab' = khata; 'jaankari' or 'details' = setup.",
    "query_daily_total: the shopkeeper wants today's total or sales number as an answer.",
    "query_owed_list: the shopkeeper wants to know who owes money.",
    "none: the request is for a screen not in the list (reports, payments, admin, anything else), or there is no request.",
    "Choose none rather than guessing a nearby screen. A wrong screen is worse than no screen.",
    "Reply only with JSON: {\"action\": \"<name or none>\", \"view\": \"<screen, or none>\", \"confidence\": <0 to 1>}.",
    "Never invent amounts, customer names or actions outside the list.",
  ].join("\n");
}

/**
 * Returns an interpreter only when the local model is chosen (LEKHNI_INTERPRETER=ollama, with `local` supplied) or a
 * hosted key is present with `makeTransport`. Otherwise null, so no provider is ever reached. A hosted key goes only
 * to `makeTransport`.
 */
export function aiInterpreterFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  makeTransport?: (key: string) => AiTransport,
  local?: AiTransport,
): AiInterpreter | null {
  // Local model: explicit opt-in, no key. The transport is built by the caller (ollama.ts), loopback-checked there.
  const transport = env[AI_PROVIDER_ENV]?.trim() === "ollama" ? local ?? null : null;
  const hosted = env[AI_KEY_ENV]?.trim();
  const chosen = transport ?? (hosted && makeTransport ? makeTransport(hosted) : null);
  if (!chosen) return null;
  return wrap(chosen);
}

function wrap(transport: AiTransport): AiInterpreter {
  return {
    async propose(text, actions) {
      const reply = await transport.complete(systemPrompt(actions), text);
      try {
        return JSON.parse(reply) as unknown;
      } catch {
        return null;
      }
    },
  };
}
