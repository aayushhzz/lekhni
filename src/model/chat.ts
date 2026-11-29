// Chat interpretation: free speech the deterministic parser cannot read goes to the chat model, which may only RESTATE
// the sentence in the parser's grammar. The parser then reads the restatement, and every number in it must appear in
// the original. The model cannot add an amount, and its output is never saved: the engine reads it back first.
// Money commands are always low confidence, so the read-back says "Pakka?".
import { parse } from "../parser/parse";
import type { Command } from "../parser/types";
import { isNumberToken } from "../domain/numberWords";
import { gate } from "../intent/gate";
import { words } from "../intent/synonyms";
import type { ActionName } from "../intent/types";
import { ModelUnavailable, type ModelClient } from "./client";
import { resolveModel, ROUTES } from "./routing";
import { aiLine } from "./replies";
import type { Lang } from "../engine/types";

export const RESTATE_SCHEMA = {
  type: "object",
  properties: { rewrite: { type: "string" } },
  required: ["rewrite"],
} as const;

const RESTATE_SYSTEM = [
  "A shopkeeper said one sentence about a khata (credit ledger). Restate it in this form, in one line:",
  "<customer> ko <quantity> <unit> <item> <amount> rupaye <udhaar|cash> for a sale,",
  "<customer> ne <amount> rupaye diye for a payment, or <customer> ka balance for a balance question.",
  "Copy every number and name exactly as spoken. Never add a number, a name or a word that was not said.",
  'Reply only with JSON: {"rewrite": "<one line>"}.',
].join("\n");

const CHAT_TO_ACTION: Partial<Record<Command["intent"], ActionName>> = {
  sale: "sale",
  payment: "payment",
  query_balance: "query_balance",
  query_daily_total: "query_daily_total",
  query_owed_list: "query_owed_list",
  undo: "undo",
};

export interface ChatResult {
  command: Command;
  /** "model" only when the restatement passed the provenance check and the gate. */
  source: "parser" | "model";
  /** One line for the shopkeeper when the model was wanted but could not answer. Otherwise null. */
  line: string | null;
}

/** The parser asks for the model only when it cannot read the sentence at all, or lacks a customer or item. */
function eligible(cmd: Command): boolean {
  if (cmd.intent === "unknown") return true;
  return cmd.intent === "clarify" && (cmd.reason === "unclear_customer" || cmd.reason === "missing_item");
}

/** Every number in the restatement must be a number the shopkeeper actually said. */
export function numbersTraceTo(original: string, rewrite: string): boolean {
  const said = new Set(words(original));
  return words(rewrite).every((w) => !(/\d/.test(w) || isNumberToken(w)) || said.has(w));
}

export async function interpretChat(
  text: string,
  client: ModelClient | null,
  lang: Lang = "hinglish",
): Promise<ChatResult> {
  const cmd = parse(text);
  if (!eligible(cmd)) return { command: cmd, source: "parser", line: null };
  if (client === null) return { command: cmd, source: "parser", line: aiLine(lang, "fallback_parser") };

  let rewrite: string;
  try {
    const installed = await client.installed(ROUTES.chat.timeoutMs);
    const model = resolveModel("chat", installed);
    if (model === null) return { command: cmd, source: "parser", line: aiLine(lang, "fallback_parser") };
    const reply = await client.chat({
      model,
      system: RESTATE_SYSTEM,
      user: text,
      schema: RESTATE_SCHEMA,
      timeoutMs: ROUTES.chat.timeoutMs,
    });
    const parsed = JSON.parse(reply) as { rewrite?: unknown };
    if (typeof parsed.rewrite !== "string" || parsed.rewrite.length > 200 || parsed.rewrite.includes("\n")) {
      return { command: cmd, source: "parser", line: null };
    }
    rewrite = parsed.rewrite;
  } catch (e) {
    const down = e instanceof ModelUnavailable || e instanceof SyntaxError;
    return { command: cmd, source: "parser", line: down ? aiLine(lang, "fallback_parser") : null };
  }

  if (!numbersTraceTo(text, rewrite)) return { command: cmd, source: "parser", line: null };
  const restated = parse(rewrite);
  const action = CHAT_TO_ACTION[restated.intent];
  if (action === undefined) return { command: cmd, source: "parser", line: null };
  const g = gate({ action, confidence: 0.85, source: "ai" }, { mode: "propose", utterance: rewrite });
  if (!g.ok) return { command: cmd, source: "parser", line: null };

  const command: Command =
    restated.intent === "sale" || restated.intent === "payment" ? { ...restated, confidence: "low" } : restated;
  return { command, source: "model", line: null };
}
