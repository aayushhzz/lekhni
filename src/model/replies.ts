// Reply lines for the AI layer. Keyed by language; a test checks each key exists in all three.
import type { Lang } from "../engine/types";

export const AI_REPLIES = {
  fallback_parser: {
    hi: "AI abhi chal nahi raha, seedha parser se samjha.",
    hinglish: "AI abhi available nahi hai, parser se samjha.",
    en: "AI is offline right now, so I understood this with the rule-based parser.",
  },
} as const;

export type AiReplyKey = keyof typeof AI_REPLIES;

export function aiLine(lang: Lang, key: AiReplyKey): string {
  return AI_REPLIES[key][lang];
}
