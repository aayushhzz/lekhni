// Deterministic voice-only app controller for Lekhni (Hindi, Hinglish, and English).
// Pure: no DOM, no network, no clock, no ledger mutation.
// Only intercepts explicit navigation/app-control commands; sales, payments, balance queries, and confirmations return null so K04/K05 handles them.
import { nameTokens } from "../engine/resolve";
import type { Lang } from "../engine/types";

export type VoiceView = "home" | "khata" | "bills" | "today" | "setup" | "talk";

export type VoiceAction =
  | { type: "navigate"; view: VoiceView }
  | { type: "open_customer"; customerId: string; customerName: string }
  | { type: "set_lang"; lang: Lang }
  | { type: "set_voice"; enabled: boolean }
  | { type: "set_theme"; theme: "dark" | "light" }
  | { type: "set_continuous"; enabled: boolean }
  | { type: "load_demo" }
  | { type: "share_last_bill" }
  | { type: "go_back" }
  | { type: "read_screen" }
  | { type: "filter_khata"; filter: "sab" | "baaki" | "advance" | "aaj" }
  | { type: "pick_item"; position: number }
  | { type: "stop_speaking" }
  | { type: "customer_bill" }
  | { type: "customer_payment" }
  | { type: "customer_statement" }
  | { type: "bill_pdf" }
  | { type: "bill_copy" }
  | { type: "bill_upi" }
  | { type: "setup_reset" };

export interface VoiceCustomerRef {
  id: string;
  name: string;
}

const MONEY_OR_TX_WORDS = new Set([
  "rupaye", "rupees", "rupee", "rupya", "rs", "paise", "paisa",
  "रुपये", "रुपए", "रुपया", "पैसे", "पैसा",
  "kg", "kilo", "kilos", "gram", "grams", "gm", "gms", "litre", "litres", "liter", "liters", "ltr", "ml",
  "packet", "packets", "pkt", "dozen", "darjan", "quintal",
  "किलो", "ग्राम", "लीटर", "मिलीलीटर", "पैकेट", "दर्जन", "क्विंटल",
  "aadha", "paav", "dedh", "dhai", "sau", "hazaar", "hazar", "lakh",
  "ek", "teen", "chaar", "paanch", "आधा", "पाव", "डेढ़", "ढाई", "सौ", "हज़ार", "हजार", "लाख",
  "एक", "तीन", "चार", "पाँच", "पांच",
  "udhaar", "udhar", "udhari", "cash", "nakad", "nagad", "credit",
  "paid", "payment", "bhugtan", "diye", "diya", "mile", "mila",
  "banao", "banani", "banaye", "make", "create", "add", "likh", "likho", "likhein",
  "undo", "cancel", "radd", "reverse", "entry", "entries", "hata", "hatao",
  "उधार", "उधारी", "नकद", "कैश", "पेमेंट", "भुगतान", "दिए", "दिया", "दिये", "मिले", "मिला",
  "बनाओ", "बनाएं", "लिखो", "लिखें", "लिख", "रद्द", "कैंसल", "एंट्री", "हटाओ", "हटा",
]);

const CONFIRM_OR_GREET = new Set([
  "haan", "haa", "ha", "ji", "sahi", "theek", "thik", "ok", "okay", "yes", "yeah", "correct",
  "nahi", "nahin", "na", "galat", "no", "nope",
  "namaste", "namaskar", "hello", "hi",
  "हाँ", "हां", "जी", "सही", "ठीक", "नहीं", "ना", "गलत", "नमस्ते",
]);

const QUESTION_OR_QUERY_WORDS = new Set([
  "kya", "kaise", "kaisa", "kaisi", "kitna", "kitne", "kitni", "kiska", "kiske", "kiski",
  "kaun", "kyun", "kab", "kahan", "what", "how", "why", "who", "when", "where", "which",
  "balance", "baaki", "baki", "bakaya", "owed", "owe", "owes",
  "batao", "bata", "bataiye", "bataye", "tell", "summarize", "explain", "check", "total",
  "क्या", "कैसे", "कैसा", "कैसी", "कितना", "कितने", "कितनी", "किसका", "किसके", "किसकी",
  "किसपर", "कौन", "क्यों", "कब", "कहाँ", "बैलेंस", "बाकी", "बकाया",
  "बताओ", "बताइए", "बताएं", "सारांश", "कुल", "जांच", "जांचो",
]);

const POLITE_FILLER = new Set([
  "please", "plz", "kripya", "kripaya", "zara", "jara", "abhi", "mujhe", "humko", "can", "could", "you",
  "कृपया", "ज़रा", "जरा", "अभी", "मुझे",
]);

const NAV_VERBS = new Set([
  "open", "show", "view", "go", "see", "visit",
  "kholo", "kholein", "khol", "dikhao", "dikhaiye", "dikha", "jao", "jaiye", "chalo", "dekho", "dekhein",
  "खोलो", "खोलें", "दिखाओ", "दिखाइए", "जाओ", "जाइए", "चलो", "देखो", "देखें",
]);

const CONNECTORS = new Set([
  "to", "for", "of", "the", "a", "an", "my", "on", "in", "at",
  "ka", "ki", "ke", "ko", "se", "mein", "me", "par", "pe", "meri", "mera", "mere",
  "का", "की", "के", "को", "से", "में", "पर", "मेरा", "मेरी", "मेरे",
]);

const SCREEN_WORDS = new Set([
  "screen", "page", "view", "tab", "स्क्रीन", "पेज",
]);

const LEDGER_NOUNS = new Set([
  "khata", "khate", "khataa", "account", "ledger", "profile", "customer", "grahak",
  "खाता", "खाते", "अकाउंट", "ग्राहक",
]);

// ---------- Devanagari -> Latin Transliteration & Phonetic Matching ----------

const DEV_INDEPENDENT_VOWELS: Record<string, string> = {
  "अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo",
  "ऋ": "ri", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o",
};

const DEV_CONSONANTS: Record<string, string> = {
  "क": "k", "क़": "q", "ख": "kh", "ख़": "kh", "ग": "g", "ग़": "g", "घ": "gh", "ङ": "n",
  "च": "ch", "छ": "chh", "ज": "j", "ज़": "z", "झ": "jh", "ञ": "n",
  "ट": "t", "ठ": "th", "ड": "d", "ड़": "r", "ढ": "dh", "ढ़": "rh", "ण": "n",
  "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "ph", "फ़": "f", "ब": "b", "भ": "bh", "म": "m",
  "य": "y", "र": "r", "ल": "l", "ळ": "l", "व": "v",
  "श": "sh", "ष": "sh", "स": "s", "ह": "h",
};

const DEV_MATRAS: Record<string, string> = {
  "ा": "a", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo",
  "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o",
};

const LABIAL_CONSONANTS = new Set(["प", "फ", "ब", "भ", "म"]);

function devanagariToLatin(token: string): string {
  const chars = [...token.normalize("NFC")];
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch in DEV_INDEPENDENT_VOWELS) {
      out += DEV_INDEPENDENT_VOWELS[ch];
      continue;
    }
    if (ch in DEV_CONSONANTS) {
      let base = DEV_CONSONANTS[ch];
      // Handle nukta when decomposed (e.g. फ + ़ -> f, ज + ़ -> z)
      if (chars[i + 1] === "\u093C") {
        if (ch === "फ") base = "f";
        else if (ch === "ज") base = "z";
        else if (ch === "ड") base = "r";
        else if (ch === "ढ") base = "rh";
        i++;
      }
      out += base;
      const next = chars[i + 1];
      if (next === "\u094D") {
        i++; // virama suppresses inherent vowel
      } else if (next && next in DEV_MATRAS) {
        out += DEV_MATRAS[next];
        i++;
      } else if (i < chars.length - 1 && next !== "ं" && next !== "ँ") {
        // Inherent 'a' except word-final schwa deletion
        out += "a";
      } else if (next === "ं" || next === "ँ") {
        out += "a";
      }
      continue;
    }
    if (ch === "ं") {
      const next = chars[i + 1];
      out += next && LABIAL_CONSONANTS.has(next) ? "m" : "n";
    } else if (ch === "ँ") {
      out += "n";
    } else if (ch === "ः") {
      out += "h";
    } else if (/[a-z0-9]/i.test(ch)) {
      out += ch.toLowerCase();
    }
  }
  return out;
}

function translitTokens(rawName: string): string[] {
  return nameTokens(rawName).map((t) => (/[\u0900-\u097F]/.test(t) ? devanagariToLatin(t) : t));
}

function normalizeLatinToken(t: string, slackVowels: boolean): string {
  let s = t
    .toLowerCase()
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/aa/g, "a")
    .replace(/ph/g, "f")
    .replace(/ngh/g, "nh")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/q/g, "k")
    .replace(/x/g, "ks")
    .replace(/(.)\1+/g, "$1");
  if (slackVowels) {
    s = s.replace(/e/g, "a");
  }
  return s;
}

function sameTokenSet(a: string[], b: string[]): boolean {
  const x = [...new Set(a)].sort();
  const y = [...new Set(b)].sort();
  return x.length > 0 && x.length === y.length && x.every((v, i) => v === y[i]);
}

function isSubsetTokens(query: string[], target: string[]): boolean {
  return query.length > 0 && query.every((w) => target.includes(w));
}

function pickSingleCustomer(
  customers: readonly VoiceCustomerRef[],
  queryPhrase: string,
): VoiceCustomerRef | null {
  const rawTokens = nameTokens(queryPhrase);
  if (rawTokens.length === 0) return null;

  // Tier 1: Exact/subset token match (same script)
  const exact1 = customers.filter((c) => sameTokenSet(nameTokens(c.name), rawTokens));
  if (exact1.length === 1) return exact1[0];
  if (exact1.length > 1) return null;

  const sub1 = customers.filter((c) => isSubsetTokens(rawTokens, nameTokens(c.name)));
  if (sub1.length === 1) return sub1[0];
  if (sub1.length > 1) return null;

  // Tier 2: Devanagari <-> Latin transliterated match (strict vowel)
  const qLat = translitTokens(queryPhrase).map((t) => normalizeLatinToken(t, false));
  const cLatList = customers.map((c) => ({
    c,
    toks: translitTokens(c.name).map((t) => normalizeLatinToken(t, false)),
  }));

  const exact2 = cLatList.filter((x) => sameTokenSet(x.toks, qLat));
  if (exact2.length === 1) return exact2[0].c;
  if (exact2.length > 1) return null;

  const sub2 = cLatList.filter((x) => isSubsetTokens(qLat, x.toks));
  if (sub2.length === 1) return sub2[0].c;
  if (sub2.length > 1) return null;

  // Tier 3: Phonetic match with e/a slack (e.g. Verma <-> वर्मा/varma)
  const qSlack = translitTokens(queryPhrase).map((t) => normalizeLatinToken(t, true));
  const cSlackList = customers.map((c) => ({
    c,
    toks: translitTokens(c.name).map((t) => normalizeLatinToken(t, true)),
  }));

  const exact3 = cSlackList.filter((x) => sameTokenSet(x.toks, qSlack));
  if (exact3.length === 1) return exact3[0].c;
  if (exact3.length > 1) return null;

  const sub3 = cSlackList.filter((x) => isSubsetTokens(qSlack, x.toks));
  return sub3.length === 1 ? sub3[0].c : null;
}

// ---------- Tokenization & Individual Intent Matchers ----------

function tokenize(text: string): string[] {
  return text
    .normalize("NFC")
    .replace(/['’]s\b/gi, "")
    .replace(/[.,;:!?।'"()[\]{}₹]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function stripSet(tokens: string[], ...sets: ReadonlySet<string>[]): string[] {
  return tokens.filter((t) => !sets.some((s) => s.has(t)));
}

function matchSetVoice(low: string[]): VoiceAction | null {
  const hasVoiceWord = low.some((w) =>
    ["awaaz", "awaz", "voice", "sound", "audio", "bolna", "आवाज़", "आवाज", "बोलना"].includes(w),
  );
  const hasOff = low.some((w) =>
    ["band", "off", "disable", "mute", "stop", "chup", "shant", "quiet", "silence", "बंद", "म्यूट", "चुप", "रोको"].includes(w),
  );
  const hasOn = low.some((w) =>
    ["chalu", "on", "enable", "unmute", "start", "shuru", "kholo", "चालू", "ऑन", "अनम्यूट", "शुरू", "खोलो"].includes(w),
  );

  const allowed = new Set([
    "awaaz", "awaz", "voice", "sound", "audio", "bolna", "speaking", "speak", "again",
    "band", "off", "disable", "mute", "stop", "chup", "raho", "ho", "jao", "shant", "quiet", "be", "silence",
    "chalu", "on", "enable", "unmute", "start", "shuru", "kholo", "turn",
    "karo", "karein", "kar", "do", "ki", "ko",
    "आवाज़", "आवाज", "बोलना", "बंद", "म्यूट", "चुप", "रहो", "चालू", "ऑन", "अनम्यूट", "शुरू", "खोलो", "करो", "करें", "कर", "दो", "की",
    ...POLITE_FILLER,
  ]);
  if (!low.every((w) => allowed.has(w))) return null;

  if (low.includes("unmute") || low.includes("अनम्यूट")) return { type: "set_voice", enabled: true };
  if (low.includes("mute") || low.includes("म्यूट")) return { type: "set_voice", enabled: false };
  if (low.some((w) => ["chup", "shant", "quiet", "silence", "चुप"].includes(w))) {
    return { type: "set_voice", enabled: false };
  }
  if (hasVoiceWord && hasOff) return { type: "set_voice", enabled: false };
  if (hasVoiceWord && hasOn) return { type: "set_voice", enabled: true };
  if (low.includes("stop") && low.includes("speaking")) return { type: "set_voice", enabled: false };
  return null;
}

function matchSetTheme(low: string[]): VoiceAction | null {
  const hasDark = low.some((w) => ["dark", "डार्क", "andhera", "raat"].includes(w));
  const hasLight = low.some((w) => ["light", "लाइट", "ujala", "din"].includes(w));
  if (!hasDark && !hasLight) return null;
  if (hasDark && hasLight) return null;

  const hasModeOrAction = low.some((w) =>
    ["mode", "theme", "मोड", "थीम", "switch", "change", "enable", "turn", "on", "off", "band", "chalu", "lagao", "karo", "लगाओ", "करो", "चालू", "बंद"].includes(w),
  );
  if (!hasModeOrAction) return null;

  const allowed = new Set([
    "dark", "light", "mode", "theme", "andhera", "raat", "ujala", "din",
    "switch", "to", "change", "set", "enable", "turn", "on", "off", "band", "chalu", "lagao", "karo", "karein", "kar", "do",
    "डार्क", "लाइट", "मोड", "थीम", "लगाओ", "करो", "करें", "कर", "दो", "चालू", "बंद", "में",
    ...POLITE_FILLER,
  ]);
  if (!low.every((w) => allowed.has(w))) return null;

  const turningOff = low.some((w) => ["off", "band", "बंद"].includes(w));
  if (hasDark) return { type: "set_theme", theme: turningOff ? "light" : "dark" };
  return { type: "set_theme", theme: turningOff ? "dark" : "light" };
}

function matchSetLang(low: string[]): VoiceAction | null {
  const isHi = low.some((w) => ["hindi", "हिन्दी", "हिंदी"].includes(w));
  const isHinglish = low.some((w) => ["hinglish", "हिंग्लिश"].includes(w));
  const isEn = low.some((w) => ["english", "angrezi", "इंग्लिश", "अंग्रेजी", "अंग्रेज़ी"].includes(w));

  const count = Number(isHi) + Number(isHinglish) + Number(isEn);
  if (count !== 1) return null;

  const allowed = new Set([
    "hindi", "hinglish", "english", "angrezi", "हिन्दी", "हिंदी", "हिंग्लिश", "इंग्लिश", "अंग्रेजी", "अंग्रेज़ी",
    "switch", "to", "change", "set", "select", "use", "speak", "talk", "reply", "respond", "in",
    "language", "bhasha", "mode", "mein", "me", "bolo", "boliye", "bol", "baat", "karo", "karein", "kar", "do", "lagao",
    "में", "बोलो", "बोलिए", "बात", "करो", "करें", "कर", "दो", "लगाओ", "भाषा", "मोड",
    ...POLITE_FILLER,
  ]);
  if (!low.every((w) => allowed.has(w))) return null;

  return { type: "set_lang", lang: isHi ? "hi" : isHinglish ? "hinglish" : "en" };
}

function matchShareLastBill(low: string[]): VoiceAction | null {
  const hasShareVerb = low.some((w) =>
    ["share", "bhejo", "bhejiye", "send", "whatsapp", "forward", "भेजो", "भेजें", "भेज", "शेयर"].includes(w),
  );
  const hasBillNoun = low.some((w) => ["bill", "bills", "invoice", "parchi", "बिल", "पर्ची"].includes(w));
  if (!hasShareVerb || !hasBillNoun) return null;

  const allowed = new Set([
    "share", "bhejo", "bhejiye", "send", "whatsapp", "forward", "karo", "karein", "kar", "do", "dein",
    "bill", "bills", "invoice", "parchi",
    "last", "latest", "recent", "previous", "aakhiri", "aakhri", "akhiri", "akhri", "pichla", "pichhla",
    "this", "the", "my", "ye", "yeh", "mera", "par", "se", "ko", "ka",
    "आखिरी", "आख़िरी", "पिछला", "बिल", "पर्ची", "भेजो", "भेजें", "भेज", "शेयर", "करो", "करें", "दें", "का", "यह", "व्हाट्सएप",
    ...POLITE_FILLER,
  ]);
  return low.every((w) => allowed.has(w)) ? { type: "share_last_bill" } : null;
}

function matchLoadDemo(low: string[]): VoiceAction | null {
  const hasDemo = low.some((w) => ["demo", "डेमो"].includes(w));
  const hasSampleShop =
    low.some((w) => ["sample", "सैंपल"].includes(w)) &&
    low.some((w) => ["shop", "dukaan", "data", "store", "शॉप", "दुकान"].includes(w));
  if (!hasDemo && !hasSampleShop) return null;

  const allowed = new Set([
    "demo", "sample", "shop", "dukaan", "data", "store", "mode",
    "load", "open", "start", "run", "try", "show", "kholo", "kholein", "chalao", "chala", "dikhao", "karo", "kar",
    "डेमो", "सैंपल", "शॉप", "दुकान", "मोड", "खोलो", "चलाओ", "दिखाओ", "शुरू", "करो",
    ...POLITE_FILLER,
  ]);
  return low.every((w) => allowed.has(w)) ? { type: "load_demo" } : null;
}

function matchGoBack(low: string[]): VoiceAction | null {
  const rest = stripSet(low, POLITE_FILLER, CONNECTORS, SCREEN_WORDS, new Set([
    "go", "jao", "jaiye", "chalo", "aao", "karo", "जाओ", "जाइए", "चलो", "आओ",
  ]));
  if (rest.length === 0) return null;
  const backWords = new Set(["back", "wapas", "vapas", "piche", "peeche", "previous", "वापस", "पीछे"]);
  return rest.every((w) => backWords.has(w)) ? { type: "go_back" } : null;
}

function matchOpenCustomer(
  words: string[],
  low: string[],
  customers: readonly VoiceCustomerRef[],
): { matched: VoiceAction } | { unclaimedName: true } | null {
  const hasNavVerb = low.some((w) => NAV_VERBS.has(w));
  if (!hasNavVerb) return null;

  // Reject if utterance refers to non-customer screens
  if (low.some((w) => [
    "home", "ghar", "mukhya", "bills", "setup", "settings", "setting", "today", "daily",
    "होम", "घर", "मुख्य", "सेटअप", "सेटिंग", "सेटिंग्स", "आज",
  ].includes(w))) {
    return null;
  }

  // Keep original casing/script from `words` while filtering out nav/filler/ledger words
  const remaining: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = low[i];
    if (
      NAV_VERBS.has(w) ||
      CONNECTORS.has(w) ||
      LEDGER_NOUNS.has(w) ||
      SCREEN_WORDS.has(w) ||
      POLITE_FILLER.has(w)
    ) {
      continue;
    }
    remaining.push(words[i]);
  }

  if (remaining.length === 0) return null;

  const customer = pickSingleCustomer(customers, remaining.join(" "));
  if (customer) {
    return { matched: { type: "open_customer", customerId: customer.id, customerName: customer.name } };
  }
  return { unclaimedName: true };
}

function matchNavigateView(low: string[]): VoiceAction | null {
  const navAndConnectors = new Set([...NAV_VERBS, ...CONNECTORS, ...SCREEN_WORDS, ...POLITE_FILLER]);
  const hadNavOrScreen = low.some((w) => NAV_VERBS.has(w) || SCREEN_WORDS.has(w));

  // 1. Home
  const homeRest = stripSet(low, navAndConnectors);
  if (homeRest.length > 0 && homeRest.every((w) => ["home", "ghar", "mukhya", "main", "होम", "घर", "मुख्य"].includes(w))) {
    return { type: "navigate", view: "home" };
  }

  // 2. Setup
  const setupRest = stripSet(low, navAndConnectors);
  const setupTokens = new Set([
    "setup", "settings", "setting", "shop", "dukaan", "jaankari",
    "सेटअप", "सेटिंग", "सेटिंग्स", "दुकान", "जानकारी",
  ]);
  if (
    setupRest.length > 0 &&
    setupRest.every((w) => setupTokens.has(w)) &&
    setupRest.some((w) => ["setup", "settings", "setting", "सेटअप", "सेटिंग", "सेटिंग्स", "जानकारी"].includes(w))
  ) {
    return { type: "navigate", view: "setup" };
  }

  // 3. Today
  const todayRest = stripSet(low, navAndConnectors);
  const hasTodayHisaab =
    (todayRest.includes("aaj") && (todayRest.includes("hisaab") || todayRest.includes("bikri"))) ||
    (todayRest.includes("आज") && (todayRest.includes("हिसाब") || todayRest.includes("बिक्री") || todayRest.includes("सारांश")));
  const isSummaryName =
    todayRest.length === 2 &&
    (todayRest[0] === "daily" || todayRest[0] === "today") &&
    todayRest[1] === "summary";
  const isTodayOnly = todayRest.length === 1 && todayRest[0] === "today";

  if ((isSummaryName && todayRest.length === 2) || ((hasTodayHisaab || isTodayOnly) && hadNavOrScreen && todayRest.length <= 2)) {
    return { type: "navigate", view: "today" };
  }

  // 4. Bills
  const billListWords = new Set(["list", "history", "all", "saare", "sabhi", "सभी", "सारे", "लिस्ट", "सूची"]);
  const hadBillListWord = low.some((w) => billListWords.has(w));
  const billsRest = stripSet(low, navAndConnectors, billListWords);
  if (
    billsRest.length === 1 &&
    (billsRest[0] === "bills" ||
      billsRest[0] === "invoices" ||
      billsRest[0] === "बिल्स" ||
      (["bill", "invoice", "parchi", "बिल", "पर्ची"].includes(billsRest[0]) && (hadNavOrScreen || hadBillListWord)))
  ) {
    return { type: "navigate", view: "bills" };
  }

  // 5. Khata
  const khataListWords = new Set(["list", "book", "all", "sabhi", "saare", "सभी", "सारे", "लिस्ट", "सूची"]);
  const hadKhataListWord = low.some((w) => khataListWords.has(w));
  const khataRest = stripSet(low, navAndConnectors, khataListWords);
  if (khataRest.length === 1) {
    if (["khata", "khate", "ledger", "खाता", "खाते"].includes(khataRest[0])) {
      return { type: "navigate", view: "khata" };
    }
    if (
      ["customer", "customers", "grahak", "ग्राहक", "ग्राहकों"].includes(khataRest[0]) &&
      (hadNavOrScreen || hadKhataListWord)
    ) {
      return { type: "navigate", view: "khata" };
    }
  }

  // 6. Talk / Baat-cheet
  const talkRest = stripSet(low, navAndConnectors);
  if (talkRest.length === 1 && ["talk", "chat", "baatcheet", "baat", "बातचीत"].includes(talkRest[0]) && hadNavOrScreen) {
    return { type: "navigate", view: "talk" };
  }

  return null;
}

// ---------- Command registry (K25 §1, §2) ----------

export type RiskLevel = "safe" | "confirm" | "money";

export interface VoiceCommand {
  id: string;
  risk: RiskLevel;
  phrases: Record<Lang, string[]>;
  /** data-act values in src/ui/app.ts that this command stands for. */
  uiActions: string[];
}

/** Every command the voice layer can match. `money` commands are never executed here (K04/K05 own them). */
export const VOICE_COMMANDS: readonly VoiceCommand[] = [
  { id: "nav.home", risk: "safe", phrases: { hi: ["होम", "मुख्य स्क्रीन खोलो"], hinglish: ["ghar jao", "home kholo"], en: ["open home", "go home"] }, uiActions: ["go"] },
  { id: "nav.khata", risk: "safe", phrases: { hi: ["खाता खोलो"], hinglish: ["khata kholo", "khata dikhao"], en: ["open khata", "show ledger"] }, uiActions: ["go"] },
  { id: "nav.bills", risk: "safe", phrases: { hi: ["बिल दिखाओ"], hinglish: ["bills dikhao", "bill list"], en: ["show bills", "open bills"] }, uiActions: ["go"] },
  { id: "nav.today", risk: "safe", phrases: { hi: ["आज का हिसाब"], hinglish: ["aaj ka hisaab", "today summary"], en: ["today summary", "daily summary"] }, uiActions: ["go"] },
  { id: "nav.setup", risk: "safe", phrases: { hi: ["सेटअप खोलो"], hinglish: ["setup kholo", "settings kholo"], en: ["open setup", "open settings"] }, uiActions: ["go"] },
  { id: "nav.back", risk: "safe", phrases: { hi: ["वापस जाओ"], hinglish: ["wapas jao", "piche jao"], en: ["go back", "back"] }, uiActions: ["back"] },
  { id: "customer.open", risk: "safe", phrases: { hi: ["खाता खोलो"], hinglish: ["Sharma ji ka khata kholo"], en: ["open customer by name"] }, uiActions: ["customer", "dup-open"] },
  { id: "list.pick", risk: "safe", phrases: { hi: ["पहला", "दूसरा", "तीसरा", "चौथा", "पांचवां"], hinglish: ["pehla", "doosra", "teesra", "chautha", "paanchva", "1", "2", "3", "4", "5"], en: ["first", "second", "third", "fourth", "fifth"] }, uiActions: ["quick", "customer", "bill"] },
  { id: "khata.filter", risk: "safe", phrases: { hi: ["सब", "बाकी", "एडवांस", "आज"], hinglish: ["sab", "baaki", "advance", "aaj"], en: ["all", "pending", "advance"] }, uiActions: ["khata-chip"] },
  { id: "settings.lang", risk: "safe", phrases: { hi: ["हिंदी में बोलो"], hinglish: ["english mein baat karo", "hinglish mode"], en: ["switch to hindi"] }, uiActions: ["lang"] },
  { id: "settings.theme", risk: "safe", phrases: { hi: ["डार्क मोड"], hinglish: ["dark mode on karo", "light mode karo"], en: ["dark mode", "light mode"] }, uiActions: ["toggle-theme"] },
  { id: "settings.voice", risk: "safe", phrases: { hi: ["आवाज़ बंद करो"], hinglish: ["awaaz band karo", "voice on karo"], en: ["mute voice", "voice on"] }, uiActions: ["toggle-voice"] },
  { id: "settings.continuous", risk: "safe", phrases: { hi: ["लगातार सुनो", "लगातार बंद करो"], hinglish: ["lagatar suno", "lagatar band karo"], en: ["continuous mode", "continuous off"] }, uiActions: ["toggle-continuous"] },
  { id: "screen.read", risk: "safe", phrases: { hi: ["सुनाओ", "पढ़ो", "हिसाब सुनाओ", "बिल सुनाओ"], hinglish: ["sunao", "padho", "briefing sunao", "hisab sunao", "hisaab sunao", "bill sunao"], en: ["read aloud", "read this", "read bill", "read briefing", "listen"] }, uiActions: ["briefing-speak", "speak"] },
  { id: "help", risk: "safe", phrases: { hi: ["मदद", "क्या बोल सकता हूँ"], hinglish: ["madad", "kya bol sakta hoon", "help"], en: ["help", "what can i say"] }, uiActions: ["quick"] },
  { id: "session.stop", risk: "safe", phrases: { hi: ["बस", "बंद करो", "चुप"], hinglish: ["bas", "band karo", "chup"], en: ["enough", "stop speaking"] }, uiActions: ["stop-voice", "bar-close"] },
  { id: "session.barge_in", risk: "safe", phrases: { hi: ["रुको"], hinglish: ["ruko"], en: ["stop"] }, uiActions: ["mic"] },
  { id: "demo.load", risk: "safe", phrases: { hi: ["डेमो खोलो"], hinglish: ["demo kholo", "sample shop load karo"], en: ["open demo", "load sample shop"] }, uiActions: ["load-starter", "onb-demo-shop", "onb-demo-full", "demo-script", "demo-gst"] },
  { id: "bill.share", risk: "confirm", phrases: { hi: ["बिल भेजो"], hinglish: ["last bill share karo", "aakhri bill whatsapp par bhejo"], en: ["share last bill"] }, uiActions: ["share"] },
  { id: "customer.wa_remind", risk: "confirm", phrases: { hi: ["रिमाइंडर भेजो"], hinglish: ["reminder bhejo"], en: ["send reminder"] }, uiActions: ["wa-remind"] },
  { id: "customer.remove_phone", risk: "confirm", phrases: { hi: ["फोन हटाओ"], hinglish: ["phone hatao"], en: ["remove phone"] }, uiActions: ["phone-remove"] },
  { id: "bill.cancel", risk: "confirm", phrases: { hi: ["बिल रद्द करो"], hinglish: ["bill cancel karo"], en: ["cancel bill"] }, uiActions: ["cancel-ask", "rev-cancel", "rev-ask", "rev-do"] },
  { id: "customer.bill", risk: "safe", phrases: { hi: ["बिल बनाओ"], hinglish: ["bill banao", "invoice banao"], en: ["make bill"] }, uiActions: ["prefill"] },
  { id: "customer.payment", risk: "safe", phrases: { hi: ["पेमेंट लो", "जमा करो"], hinglish: ["payment lo", "jama karo"], en: ["take payment"] }, uiActions: ["prefill"] },
  { id: "customer.statement", risk: "confirm", phrases: { hi: ["हिसाब भेजो"], hinglish: ["hisab bhejo", "statement bhejo"], en: ["send statement"] }, uiActions: ["wa-statement"] },
  { id: "bill.pdf", risk: "safe", phrases: { hi: ["पीडीएफ डाउनलोड करो"], hinglish: ["pdf download karo"], en: ["download pdf"] }, uiActions: ["bill-pdf"] },
  { id: "bill.copy", risk: "safe", phrases: { hi: ["बिल कॉपी करो"], hinglish: ["bill copy karo"], en: ["copy bill"] }, uiActions: ["copy-bill"] },
  { id: "bill.upi", risk: "safe", phrases: { hi: ["यूपीआई दिखाओ"], hinglish: ["upi dikhao", "qr dikhao"], en: ["show upi"] }, uiActions: ["pay-upi"] },
  { id: "setup.reset", risk: "confirm", phrases: { hi: ["नई दुकान"], hinglish: ["nayi dukaan"], en: ["reset shop", "new shop"] }, uiActions: ["reset-shop"] },
];

/** data-act values in src/ui/app.ts with no voice command, and why. Every entry needs a non-empty reason. */
export const NON_VOICE_ACTIONS: Readonly<Record<string, string>> = {
  "type-toggle": "keyboard toggle on the Voice Stage; opening the text box is a tap, and typing stays a tap-only path",
  "briefing-speak": "Sunao button on the briefing; the spoken \"sunao\" goes through the briefing intent (intelligence.ts), not this registry",
  "backup": "backup reminder link; a tap-only prompt",
  "bar-toggle": "floating Lekhni circle that opens the agent sheet; a tap target, voice opens the sheet with the mic",
  "dup-new": "duplicate-customer prompt; creating a new customer needs typed confirmation",
  "import-cancel": "import flow; file-based, no voice path in MVP",
  "import-go": "import flow; file-based, no voice path in MVP",
  "import-tax": "import flow; file-based, no voice path in MVP",
  "item-add": "setup item list row; typed entry only",
  "item-remove": "setup item list row; typed entry only",
  "no": "confirm answer button; voice yes/no goes through the confirm flow, not this registry",
  "yes": "confirm answer button; voice yes/no goes through the confirm flow, not this registry",
  "notice-dismiss": "notice banner dismiss; tap only",
  "onb-back": "onboarding step navigation; voice 'back' works in onboarding",
  "onb-next": "onboarding step navigation; voice 'next' / 'aage' works in onboarding",
  "onb-preset": "onboarding business-type card; voice preset name works in onboarding",
  "onb-test-voice": "onboarding microphone test button; voice 'test' works in onboarding",
  "rename-open": "opens the rename form; typing path",
  "retry": "retry failed voice or sync step; tap only",
  "toggle-new": "toggles the new-entry form; typing path",
  "toggle-wispr": "speech provider toggle in settings; a setting, not a voice command",
  "cust-statement-pdf": "downloads the customer party statement PDF; tap-only download",
};

/** Canonical 0-based positions for list.pick. Digits 1–5 are included on purpose. */
const POSITION_WORDS: Readonly<Record<string, number>> = {
  pehla: 0, "पहला": 0, first: 0, "1": 0,
  doosra: 1, "दूसरा": 1, second: 1, "2": 1,
  teesra: 2, "तीसरा": 2, third: 2, "3": 2,
  chautha: 3, "चौथा": 3, fourth: 3, "4": 3,
  paanchva: 4, "पांचवां": 4, fifth: 4, "5": 4,
};

/** Canonical khata filter keys for khata.filter. */
const FILTER_WORDS: Readonly<Record<string, string>> = {
  sab: "sab", "सब": "sab", all: "sab",
  baaki: "baaki", "बाकी": "baaki", pending: "baaki",
  advance: "advance", "एडवांस": "advance",
  aaj: "aaj", "आज": "aaj",
};

/** Commands matched only when the whole utterance equals one of their phrases. */
const EXACT_IDS = new Set([
  "list.pick", "khata.filter", "help", "session.stop", "session.barge_in",
  "screen.read", "settings.continuous",
  "customer.wa_remind", "customer.remove_phone", "bill.cancel",
  "customer.bill", "customer.payment", "customer.statement",
  "bill.pdf", "bill.copy", "bill.upi", "setup.reset",
]);

const EXACT_SIMPLE_ACTIONS: Readonly<Record<string, VoiceAction>> = {
  "screen.read": { type: "read_screen" },
  "session.stop": { type: "stop_speaking" },
  "session.barge_in": { type: "stop_speaking" },
  "customer.bill": { type: "customer_bill" },
  "customer.payment": { type: "customer_payment" },
  "customer.statement": { type: "customer_statement" },
  "bill.pdf": { type: "bill_pdf" },
  "bill.copy": { type: "bill_copy" },
  "bill.upi": { type: "bill_upi" },
  "setup.reset": { type: "setup_reset" },
};

export interface VoiceMatch {
  id: string;
  risk: RiskLevel;
  /** App action, when the command maps to one (used by parseVoiceControl). */
  action?: VoiceAction;
  /** list.pick: 0-based index. */
  position?: number;
  /** khata.filter: canonical key (sab, baaki, advance, aaj). */
  arg?: string;
}

function normalizePhrase(text: string): string {
  return text.normalize("NFC").toLowerCase().replace(/[.,;:!?।'"()[\]{}₹]/g, " ").replace(/\s+/g, " ").trim();
}

/** 0-based list position for an ordinal word or digit 1–5, or null. */
export function pickPosition(text: string): number | null {
  const pos = POSITION_WORDS[normalizePhrase(text)];
  return pos === undefined ? null : pos;
}

function riskOf(id: string): RiskLevel {
  return VOICE_COMMANDS.find((c) => c.id === id)?.risk ?? "safe";
}

function exactMatch(phrase: string): VoiceMatch | null {
  for (const cmd of VOICE_COMMANDS) {
    if (!EXACT_IDS.has(cmd.id)) continue;
    const hit = Object.values(cmd.phrases).flat().some((p) => normalizePhrase(p) === phrase);
    if (!hit) continue;
    if (cmd.id === "list.pick") {
      const position = pickPosition(phrase);
      return position === null ? null : { id: cmd.id, risk: cmd.risk, position, action: { type: "pick_item", position } };
    }
    if (cmd.id === "khata.filter") {
      const filter = FILTER_WORDS[phrase] as "sab" | "baaki" | "advance" | "aaj";
      return { id: cmd.id, risk: cmd.risk, arg: filter, action: { type: "filter_khata", filter } };
    }
    const simple = EXACT_SIMPLE_ACTIONS[cmd.id];
    if (simple) return { id: cmd.id, risk: cmd.risk, action: simple };
    if (cmd.id === "settings.continuous") {
      const off = phrase.includes("band") || phrase.includes("off") || phrase.includes("बंद");
      return { id: cmd.id, risk: cmd.risk, action: { type: "set_continuous", enabled: !off } };
    }
    return { id: cmd.id, risk: cmd.risk };
  }
  return null;
}

function idOf(action: VoiceAction): string {
  switch (action.type) {
    case "navigate": return `nav.${action.view}`;
    case "open_customer": return "customer.open";
    case "set_lang": return "settings.lang";
    case "set_voice": return "settings.voice";
    case "set_theme": return "settings.theme";
    case "set_continuous": return "settings.continuous";
    case "load_demo": return "demo.load";
    case "share_last_bill": return "bill.share";
    case "go_back": return "nav.back";
    case "read_screen": return "screen.read";
    case "filter_khata": return "khata.filter";
    case "pick_item": return "list.pick";
    case "stop_speaking": return "session.stop";
    case "customer_bill": return "customer.bill";
    case "customer_payment": return "customer.payment";
    case "customer_statement": return "customer.statement";
    case "bill_pdf": return "bill.pdf";
    case "bill_copy": return "bill.copy";
    case "bill_upi": return "bill.upi";
    case "setup_reset": return "setup.reset";
  }
}

/**
 * Matches one utterance to a registry command (K25 §1). Pure: no clock, no network, no ledger.
 * Returns null for sales, payments, questions, confirmations and greetings (K04/K05 own those).
 */
export function matchVoiceCommand(
  text: string,
  customers: readonly VoiceCustomerRef[],
): VoiceMatch | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // Whole-utterance phrases first, so "1", "bas" or "aaj" work even though the guards below would reject them.
  const exact = exactMatch(normalizePhrase(trimmed));
  if (exact) return exact;

  // Reject any digits (ASCII or Devanagari): ledger entries and amounts never route to app controls.
  if (/[0-9०-९]/.test(trimmed)) return null;

  const words = tokenize(trimmed);
  if (words.length === 0) return null;
  const low = words.map((w) => w.toLowerCase());

  // Guards: never hijack K04/K05 transactions, confirmations, greetings, or questions.
  if (low.some((w) => MONEY_OR_TX_WORDS.has(w))) return null;
  if (low.some((w) => QUESTION_OR_QUERY_WORDS.has(w))) return null;
  // Only when the whole utterance is a confirmation or greeting: "Sharma ji" must still reach customer matching.
  if (low.every((w) => CONFIRM_OR_GREET.has(w))) return null;

  const action =
    matchSetVoice(low) ??
    matchSetTheme(low) ??
    matchSetLang(low) ??
    matchShareLastBill(low) ??
    matchLoadDemo(low) ??
    matchGoBack(low) ??
    matchNavigateView(low);
  if (action) return { id: idOf(action), risk: riskOf(idOf(action)), action };

  const custRes = matchOpenCustomer(words, low, customers);
  if (custRes && "matched" in custRes) {
    return { id: "customer.open", risk: riskOf("customer.open"), action: custRes.matched };
  }
  return null;
}
