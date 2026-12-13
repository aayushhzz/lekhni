// K23 §5. The fixed system prompt and the reply schema. The only owner data in the user message is the pack: ids,
// dates, paise and counts. No names, no phone numbers, no free text from the owner.
import type { Lang } from "../engine/types";
import type { ContextPack } from "./pack";
import { OPENS, SUGGESTION_TYPES } from "./rules";

export const SYSTEM_PROMPT = [
  "You are a business advisor for a small Indian shop that sells on credit.",
  "You get a list of facts. Each fact has an id and values computed by code. Pick the most useful next steps.",
  "Rules: cite only fact ids from the list. Never compute, change or invent a number; copy numbers exactly from the facts.",
  "Never name a customer. Never state a cause. Never predict. Never use the words submitted, filed, approved or guaranteed.",
  "Never advise borrowing or lending money. Never say anything about GST or government status.",
  "Reply with JSON only, shaped as {\"suggestions\": [ ... ]}. Each item has id, type, factIds, reason, action, priority.",
  "reason is one short line in the requested language. action is {\"opens\": one of the opens list, \"params\": {}}.",
].join("\n");

export const ADVICE_SCHEMA = {
  type: "object",
  properties: {
    suggestions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          type: { type: "string", enum: [...SUGGESTION_TYPES] },
          factIds: { type: "array", items: { type: "string" } },
          reason: { type: "string" },
          action: {
            type: "object",
            properties: { opens: { type: "string", enum: [...OPENS] }, params: { type: "object" } },
            required: ["opens", "params"],
          },
          priority: { type: "integer", minimum: 1, maximum: 5 },
        },
        required: ["id", "type", "factIds", "reason", "action", "priority"],
      },
    },
  },
  required: ["suggestions"],
} as const;

export function userMessage(pack: ContextPack, lang: Lang): string {
  return JSON.stringify({
    language: lang,
    asOf: pack.asOf,
    types: SUGGESTION_TYPES,
    opens: OPENS,
    facts: pack.facts.map((f) => ({ id: f.id, kind: f.kind, subject: f.subject, values: f.values })),
  });
}
