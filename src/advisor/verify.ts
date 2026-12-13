// K23 §6. The verifier runs on every model suggestion before display. Pure. A failing suggestion is dropped, and the
// rule-based version with the same key replaces it when one exists. Returns the first rule broken, or null.
import { formatINR } from "../domain/money";
import type { ContextPack, Fact } from "./pack";
import type { Suggestion } from "./rules";

export type VerifyRule = "V1" | "V2" | "V3" | "V4" | "V5";

// K05 §6 and K21 T1/T2 words, advice to borrow or lend (DECISIONS §5), and GST or government status claims (rule 9).
const FORBIDDEN_RE = /\b(loans?|legal|court|police|penalty|interest|submitted|filed|approved|guaranteed|threat|borrow\w*|lend\w*|invest\w*|karz\w*|gst\b.*\b(registered|approved|compliant|filed|submitted|certified)|government)\b|ब्याज|जुर्माना|कोर्ट|पुलिस|कानूनी|धमकी|गारंटी|सरकार/i;
const CAUSAL_RE = /\b(isliye|kyunki|kyonki|because|due to|wajah se|vajah se)\b|इसलिए|क्योंकि/i;
const PREDICT_RE = /\b(hoga|hogi|honge|milega|milegi|aayega|aayegi|zaroor|pakka|will|may|might|could|expect\w*|forecast\w*)\b|होगा|मिलेगा|शायद/i;
const HEDGE_RE = /\bho sakta hai\b|हो सकता है/i;
const PLACEHOLDER_RE = /\{[^}]*\}|\[[^\]]*\]|<[^>]*>|\bNAME\b|\bCUSTOMER\b/;
const DATE_RE = /\b\d{4}-\d{2}-\d{2}\b/g;
const NUMBER_RE = /\d+(?:[.,]\d+)*/g;

/** Capitalised words the templates and the prompt use at the start of a sentence. Anything else capitalised must be a cited name. */
const ALLOWED_CAP = new Set([
  "Ek", "Cash", "Kul", "Aaj", "Kaun", "Yaad", "Pichhle", "Pehle", "Naya", "Item", "Tax", "Reminder", "Bill", "Udhaar",
  "Draft", "Which", "How", "One", "You", "Record", "Set", "Add", "Aap", "No", "Entry",
]);

/** Every number a cited fact can show, in the form the reason would print it (commas removed). */
function allowedNumbers(facts: Fact[]): Set<string> {
  const out = new Set<string>();
  for (const f of facts) {
    for (const [key, v] of Object.entries(f.values)) {
      if (typeof v !== "number") continue;
      if (key.endsWith("Paise")) {
        const whole = Math.floor(Math.abs(v) / 100);
        const frac = String(Math.abs(v) % 100).padStart(2, "0");
        out.add(String(whole));
        out.add(`${whole}.${frac}`);
        out.add(formatINR(v).replace(/[^\d.]/g, ""));
      } else {
        out.add(String(v));
      }
    }
  }
  return out;
}

/** Returns the first rule the suggestion breaks, or null when it passes. `facts` are the cited facts only. */
export function verify(s: Suggestion, pack: ContextPack, names: ReadonlyMap<string, string>): VerifyRule | null {
  const cited = pack.facts.filter((f) => s.factIds.includes(f.id));
  const text = s.reason;

  // V3: forbidden, threat, borrow/lend and status words.
  if (FORBIDDEN_RE.test(text)) return "V3";

  // V4: a causal claim needs a fact with causalNote set by code. None is set, so any causal word fails.
  if (CAUSAL_RE.test(text) && !cited.some((f) => f.causalNote)) return "V4";

  // V5: prediction words never pass. The hedge "ho sakta hai" passes only for a promise-dependent fact.
  if (PREDICT_RE.test(text)) return "V5";
  if (HEDGE_RE.test(text) && !cited.some((f) => f.dependsOnPromise)) return "V5";

  // V2: placeholders must resolve; every date must be a cited date; no name outside the cited customers.
  if (PLACEHOLDER_RE.test(text)) return "V2";
  const citedDates = new Set(cited.flatMap((f) => Object.values(f.values)).filter((v): v is string => typeof v === "string"));
  const dates = text.match(DATE_RE) ?? [];
  if (dates.some((d) => !citedDates.has(d))) return "V2";
  const citedIds = new Set(cited.map((f) => f.subject).filter((id) => id !== ""));
  for (const [id, name] of names) {
    if (!citedIds.has(id) && name !== "" && text.includes(name)) return "V2";
  }
  const citedTokens = new Set([...citedIds].flatMap((id) => (names.get(id) ?? "").split(/\s+/)));
  for (const word of text.match(/\p{Lu}\p{Ll}+/gu) ?? []) {
    if (!citedTokens.has(word) && !ALLOWED_CAP.has(word)) return "V2";
  }

  // V1: every other number in the reason must be a number a cited fact shows.
  const allowed = allowedNumbers(cited);
  const rest = text.replace(DATE_RE, " ");
  for (const m of rest.match(NUMBER_RE) ?? []) {
    if (!allowed.has(m.replace(/,/g, ""))) return "V1";
  }
  return null;
}
