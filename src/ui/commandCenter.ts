// K29 §1: the command center's pure pieces. The one-line intelligence pulse under the Orb, and the "Remind <client>" voice phrase.
// No DOM writes, no clock, no writes to the ledger. A tap only routes text back through the existing voice path.
import type { Lang } from "../engine/types";
import { renderAlert } from "../problems/render";
import type { IntelSnapshot } from "./intelligence";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface Pulse {
  tone: "act" | "watch" | "ok";
  text: string;   // one line, already in the session's language
  say: string;    // the phrase a tap routes through the voice path (matchVoiceIntel routes it)
}

const ALL_CLEAR: Record<Lang, string> = {
  en: "All caught up. No urgent money risk right now.",
  hinglish: "Sab theek hai. Abhi koi zaroori risk nahi.",
  hi: "सब ठीक है। अभी कोई ज़रूरी जोखिम नहीं।",
};

/** K29 §1: the top risk from the verified detection, as one calm line. The tap phrase is picked so the existing router answers it. */
export function pulseFor(snap: IntelSnapshot, names: Map<string, string>, lang: Lang): Pulse {
  const top = snap.detection.alerts[0];
  if (!top) return { tone: "ok", text: ALL_CLEAR[lang], say: "What should I do?" };
  return {
    tone: top.severity === "act" ? "act" : "watch",
    text: renderAlert(top, names, lang),
    say: top.code === "cash_shortage" ? "Cash check" : "What should I do?",
  };
}

export function pulseHtml(p: Pulse): string {
  return `<button class="intel-pulse tone-${p.tone}" type="button" data-act="pulse" data-say="${esc(p.say)}">`
    + `<span class="intel-pulse-dot" aria-hidden="true"></span>`
    + `<span class="intel-pulse-text">${esc(p.text)}</span></button>`;
}

const REMIND_RE = /^\s*remind\s+(.+?)\s*$/i;

/**
 * "Remind <client>": the client id for a single, unambiguous name match, or null.
 * A name that matches two clients is not guessed (L4); the caller says so.
 */
export function matchRemindPhrase(text: string, customers: { id: string; name: string }[]): string | null {
  const m = REMIND_RE.exec(text);
  if (!m) return null;
  const q = m[1].toLowerCase();
  const hits = customers.filter((c) => c.name.toLowerCase() === q);
  const pool = hits.length > 0 ? hits : customers.filter((c) => c.name.toLowerCase().includes(q));
  return pool.length === 1 ? pool[0].id : null;
}
