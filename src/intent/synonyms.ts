// Deterministic synonyms for navigation and query phrasings (Hindi, Hinglish, English, Devanagari).
// Whole-utterance matching only: a word that is not a filler, verb or phrase word makes the match fail, so a customer
// name, an amount or an unknown word is never swallowed. Two screens matching at once is ambiguous, so nothing matches.
// Pure: no I/O, no clock. Rules: a daily or owed query needs a core word and a metric/who word; a screen phrase needing
// a verb ("aaj ka hisaab kholo") does not fire on a bare phrase ("aaj ka hisaab batao" is a query, not a screen).
import type { VoiceView } from "../ai/voiceNav";

/** Normalised words: NFC, lowercase, punctuation removed, "'s" dropped ("today's" → "today"). */
export function words(text: string): string[] {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/** Words ignored when matching. Polite fillers and case/possessive markers. */
const FILLER = new Set([
  "please", "plz", "kripya", "kripaya", "zara", "jara", "abhi", "mujhe", "humko", "mera", "meri", "mere", "ka", "ki", "ke",
  "ko", "se", "mein", "me", "par", "pe", "the", "a", "an", "my", "to", "of", "on", "in", "for", "ji", "bhai", "ek",
  "कृपया", "ज़रा", "जरा", "अभी", "मुझे", "का", "की", "के", "को", "में", "जी",
]);

/** Verbs that ask to open or see a screen. Their presence is what lets a screen phrase that needs a verb fire. */
const NAV_VERBS = new Set([
  "open", "show", "view", "go", "see", "visit", "kholo", "kholiye", "kholein", "khol", "dikhao", "dikhaiye", "dikhayein",
  "dikha", "jao", "jaiye", "chalo", "dekho", "dekhein", "dekhiye", "lao", "do", "dijiye", "karo", "kar",
  "खोलो", "खोलिए", "खोलें", "खोल", "दिखाओ", "दिखाइए", "जाओ", "चलो", "देखो", "देखें",
]);

/** Words allowed around a screen phrase: verbs and screen words. */
const NAV_NOISE = new Set([
  ...NAV_VERBS,
  "screen", "page", "tab", "स्क्रीन", "पेज",
]);

const RUPEE_OR_QTY = /[0-9०-९]|rupaye|rupees|rupee|rs|kilo|kg|litre|packet|पैसे|रुपये|रुपए/i;

interface ViewRule {
  view: VoiceView;
  /** true: the utterance must also contain a verb such as kholo / dikhao / open. */
  needsVerb: boolean;
  phrases: string[][];
}

const VIEW_RULES: ViewRule[] = [
  {
    view: "khata", needsVerb: false,
    phrases: [
      ["khata"], ["khate"], ["khaata"], ["khatha"], ["khaate"], ["ledger"], ["khata", "book"], ["khaata", "book"],
      ["udhaar", "khata"], ["grahak", "list"], ["grahak"], ["customers"], ["customer", "list"], ["accounts"],
      ["खाता"], ["खाते"], ["ग्राहक"], ["लेजर"],
    ],
  },
  {
    view: "bills", needsVerb: false,
    phrases: [
      ["bills"], ["bill"], ["invoices"], ["invoice"], ["parchi"], ["bill", "list"], ["bill", "history"],
      ["sabhi", "bills"], ["saare", "bills"], ["all", "bills"], ["बिल"], ["बिल्स"], ["पर्ची"],
    ],
  },
  {
    view: "today", needsVerb: true,
    phrases: [
      ["aaj", "hisaab"], ["aaj", "bikri"], ["aaj"], ["today"], ["today", "summary"], ["daily", "summary"],
      ["aaj", "summary"], ["today", "sales"], ["आज"], ["आज", "हिसाब"], ["आज", "बिक्री"],
    ],
  },
  {
    view: "home", needsVerb: false,
    phrases: [["home"], ["ghar"], ["mukhya"], ["main", "screen"], ["dashboard"], ["होम"], ["घर"], ["मुख्य"]],
  },
  {
    view: "setup", needsVerb: false,
    phrases: [
      ["setup"], ["settings"], ["setting"], ["setup", "screen"], ["shop", "details"], ["dukaan", "jaankari"],
      ["jaankari"], ["सेटअप"], ["सेटिंग"], ["सेटिंग्स"], ["जानकारी"],
    ],
  },
];

/** The first occurrence of `phrase` removed from `toks`, or null when it is not there. */
function withoutPhrase(toks: string[], phrase: string[]): string[] | null {
  for (let i = 0; i + phrase.length <= toks.length; i++) {
    if (phrase.every((w, j) => toks[i + j] === w)) return [...toks.slice(0, i), ...toks.slice(i + phrase.length)];
  }
  return null;
}

/** "khata kholo", "open ledger", "mujhe grahak list dikhaiye" → khata. Null when not a screen request or ambiguous. */
export function matchNavigation(text: string): VoiceView | null {
  if (RUPEE_OR_QTY.test(text)) return null;
  const all = words(text);
  if (all.length === 0 || all.length > 6) return null;
  const hasVerb = all.some((w) => NAV_VERBS.has(w));
  const core = all.filter((w) => !FILLER.has(w));
  const hits = new Set<VoiceView>();
  for (const rule of VIEW_RULES) {
    if (rule.needsVerb && !hasVerb) continue;
    for (const phrase of rule.phrases) {
      const rest = withoutPhrase(core, phrase);
      if (rest !== null && rest.every((w) => NAV_NOISE.has(w))) {
        hits.add(rule.view);
        break;
      }
    }
  }
  return hits.size === 1 ? [...hits][0] : null;
}

// ---------- queries ----------

const DAILY_CORE = new Set(["aaj", "today", "todays", "daily", "din"]);
const DAILY_METRIC = new Set(["total", "hisaab", "bikri", "bika", "sales", "kamaya", "kamai", "collection", "summary"]);
const DAILY_OTHER = new Set([
  "kitna", "kitne", "kitni", "kya", "hai", "hain", "batao", "bata", "bataiye", "bataye", "tell", "show", "dikhao",
  "how", "much", "what", "kaisa", "kaisi", "aaj", "ab", "sab",
]);

const OWED_CORE = new Set(["baaki", "baki", "bakaya", "udhaar", "owed", "owe", "owes", "pending", "बाकी", "बकाया", "उधार"]);
const OWED_WHO = new Set([
  "kiska", "kiske", "kiski", "kis", "kisne", "kaun", "who", "sabka", "sabhi", "saare", "sab", "all", "which",
  "list", "lista", "सबका", "किसका", "किसके", "कौन", "सभी", "सारे", "लिस्ट", "सूची",
]);
const OWED_OTHER = new Set([
  "kitna", "kitne", "kitni", "hai", "hain", "batao", "bata", "bataiye", "tell", "show", "dikhao", "kya", "dena", "paisa",
  "देना", "पैसा", "है", "हैं",
]);

/** Which query the words ask for: today's total, or who owes what. Null for anything else (e.g. a named customer). */
export function matchQuery(text: string): "query_daily_total" | "query_owed_list" | null {
  if (RUPEE_OR_QTY.test(text)) return null;
  const all = words(text);
  if (all.length === 0 || all.length > 8) return null;
  const core = all.filter((w) => !FILLER.has(w));
  const daily =
    core.some((w) => DAILY_CORE.has(w)) &&
    core.some((w) => DAILY_METRIC.has(w)) &&
    core.every((w) => DAILY_CORE.has(w) || DAILY_METRIC.has(w) || DAILY_OTHER.has(w));
  const owed =
    core.some((w) => OWED_CORE.has(w)) &&
    core.some((w) => OWED_WHO.has(w) || OWED_CORE.has(w)) &&
    core.every((w) => OWED_CORE.has(w) || OWED_WHO.has(w) || OWED_OTHER.has(w));
  if (daily && owed) return null;
  if (daily) return "query_daily_total";
  if (owed) return "query_owed_list";
  return null;
}
