// Deterministic voice-only app controller for Lekhni (Hindi, Hinglish, and English).
// Pure: no DOM, no network, no clock, no ledger mutation.
// Only intercepts explicit navigation/app-control commands; sales, payments, balance queries, and confirmations return null so K04/K05 handles them.
import { nameTokens } from "../engine/resolve";
import type { Lang } from "../engine/types";

export type VoiceView = "home" | "khata" | "bills" | "today" | "setup";

export type VoiceAction =
  | { type: "navigate"; view: VoiceView }
  | { type: "open_customer"; customerId: string; customerName: string }
  | { type: "set_lang"; lang: Lang }
  | { type: "set_voice"; enabled: boolean }
  | { type: "set_theme"; theme: "dark" | "light" }
  | { type: "load_demo" }
  | { type: "share_last_bill" }
  | { type: "go_back" };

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

  return null;
}

/**
 * Parses explicit voice navigation and app-control commands in Hindi, Hinglish, and English.
 * Returns `null` for sales, payments, balance/total queries, confirmations, and open-ended questions.
 */
export function parseVoiceControl(
  text: string,
  customers: readonly VoiceCustomerRef[],
): VoiceAction | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // Reject any digits (ASCII or Devanagari) — ledger entries/amounts never route to app controls
  if (/[0-9०-९]/.test(trimmed)) return null;

  const words = tokenize(trimmed);
  if (words.length === 0) return null;
  const low = words.map((w) => w.toLowerCase());

  // Early safety guards: never hijack K04/K05 transactions, confirmations, greetings, or questions
  if (low.some((w) => MONEY_OR_TX_WORDS.has(w))) return null;
  if (low.some((w) => QUESTION_OR_QUERY_WORDS.has(w))) return null;
  if (low.length <= 2 && CONFIRM_OR_GREET.has(low[0])) return null;

  // 1. App & Voice controls (most specific keywords first)
  const voiceAct = matchSetVoice(low);
  if (voiceAct) return voiceAct;

  const themeAct = matchSetTheme(low);
  if (themeAct) return themeAct;

  const langAct = matchSetLang(low);
  if (langAct) return langAct;

  const shareAct = matchShareLastBill(low);
  if (shareAct) return shareAct;

  const demoAct = matchLoadDemo(low);
  if (demoAct) return demoAct;

  const backAct = matchGoBack(low);
  if (backAct) return backAct;

  // 2. Screen navigation (runs before open_customer so "बिल दिखाओ" / "आज का हिसाब खोलो" never fall into customer matching)
  const navAct = matchNavigateView(low);
  if (navAct) return navAct;

  // 3. Customer khata navigation
  const custRes = matchOpenCustomer(words, low, customers);
  if (custRes) {
    return "matched" in custRes ? custRes.matched : null;
  }

  return null;
}
