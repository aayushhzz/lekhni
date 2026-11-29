// K05 §4. Approval gate, checked before the parser. A message approves a pending write only when every word is an
// approval word ("haan likh do", "ji", "save karo", "theek hai"). Anything else (a number, an item, a name) is a new command,
// so "haan 200 rupaye" or "haan likh do 200" can never save by accident. Pure: no I/O, no clock.

// Words that approve on their own.
const STANDALONE = new Set([
  "haan", "haa", "ha", "ji", "ok", "okay", "yes", "done", "theek", "thik", "sahi", "bilkul", "pakka",
  "dedo", "kardo", "likhdo", "banado",
  "हाँ", "हां", "जी", "ठीक", "सही", "ओके",
]);
// Verbs that need a helper word after them ("likh do", "save karo").
const VERB = new Set(["likh", "kar", "bana", "de", "save", "लिख", "कर", "बना", "दे", "सेव"]);
// Helper words, valid only directly after a verb, or after theek/thik/sahi ("theek hai").
const HELPER = new Set(["do", "dijiye", "karo", "kijiye", "lo", "hai", "दो", "दीजिए", "करो", "कीजिए", "है"]);
const ADJ = new Set(["theek", "thik", "sahi", "ठीक", "सही"]);
// Polite fillers that do not change the meaning.
const FILLER = new Set(["please", "bhai", "ab", "कृपया"]);

/** Lowercased words. Digits and other symbols are kept as tokens, so "200" is a word that is not an approval word. */
function words(text: string): string[] {
  return text.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().split(/\s+/).filter(Boolean);
}

export function isApproval(text: string): boolean {
  const toks = words(text);
  if (toks.length === 0 || toks.length > 4) return false;
  let approves = false;
  let prev = "";
  for (const w of toks) {
    if (FILLER.has(w)) { prev = w; continue; }
    if (STANDALONE.has(w)) { approves = true; prev = w; continue; }
    if (HELPER.has(w)) {
      if (!(VERB.has(prev) || ADJ.has(prev))) return false;
      approves = true;
      prev = w;
      continue;
    }
    if (VERB.has(w)) { prev = w; continue; }
    return false;
  }
  // A verb must be followed by its helper ("likh" alone is not an approval).
  return approves && !VERB.has(toks[toks.length - 1]);
}
