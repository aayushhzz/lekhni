// Speech normalizer for Lekhni neural & browser TTS (hi / hinglish / en).
// Pure: no DOM, no network, no clock. Converts currency, units, and common Hinglish kirana vocabulary
// into clean Devanagari (for hi/hinglish) or clear English (for en) so Piper hi_IN-rohan-medium speaks naturally.
import type { Lang } from "../engine/types";

const DEVANAGARI_DIGITS = /[०-९]/g;

function normalizeDigits(text: string): string {
  return text.normalize("NFC").replace(DEVANAGARI_DIGITS, (ch) => String(ch.charCodeAt(0) - 0x0966));
}

function formatCurrencyParts(
  negative: boolean,
  rupeesRaw: string,
  paiseRaw: string | undefined,
  lang: Lang,
): string {
  const rupees = Number(rupeesRaw.replace(/,/g, ""));
  const paise = paiseRaw ? Number((paiseRaw + "00").slice(0, 2)) : 0;
  const rupeesStr = rupeesRaw.replace(/,/g, "").replace(/^0+(?=\d)/, "") || "0";

  if (lang === "en") {
    const prefix = negative ? "minus " : "";
    const rUnit = rupees === 1 ? "rupee" : "rupees";
    const pUnit = paise === 1 ? "paisa" : "paise";
    if (rupees === 0 && paise > 0) return `${prefix}${paise} ${pUnit}`;
    if (paise > 0) return `${prefix}${rupeesStr} ${rUnit} ${paise} ${pUnit}`;
    return `${prefix}${rupeesStr} ${rUnit}`;
  }

  const prefix = negative ? "माइनस " : "";
  const rUnit = rupees === 1 ? "रुपया" : "रुपये";
  const pUnit = paise === 1 ? "पैसा" : "पैसे";
  if (rupees === 0 && paise > 0) return `${prefix}${paise} ${pUnit}`;
  if (paise > 0) return `${prefix}${rupeesStr} ${rUnit} ${paise} ${pUnit}`;
  return `${prefix}${rupeesStr} ${rUnit}`;
}

function expandCurrency(text: string, lang: Lang): string {
  const withAmounts = text.replace(
    /(-?)\s*(?:₹|Rs\.?|INR)\s*(\d+(?:,\d+)*(?:\.\d{1,2})?)(?:\s*\/-)?/gi,
    (_m, neg: string, num: string) => {
      const [whole, frac] = num.split(".");
      return ` ${formatCurrencyParts(neg === "-", whole, frac, lang)} `;
    },
  );
  // Standalone ₹ symbol (e.g. "Ye ₹ poore saman ka hai")
  return withAmounts.replace(/₹/g, lang === "en" ? " rupees " : " रुपये ");
}

const HI_UNIT_MAP: Record<string, string> = {
  kg: "किलो",
  kgs: "किलो",
  kilo: "किलो",
  kilos: "किलो",
  kilogram: "किलो",
  kilograms: "किलो",
  gm: "ग्राम",
  gms: "ग्राम",
  gram: "ग्राम",
  grams: "ग्राम",
  ltr: "लीटर",
  ltrs: "लीटर",
  litre: "लीटर",
  litres: "लीटर",
  liter: "लीटर",
  liters: "लीटर",
  ml: "मिलीलीटर",
  milliliter: "मिलीलीटर",
  milliliters: "मिलीलीटर",
  millilitre: "मिलीलीटर",
  millilitres: "मिलीलीटर",
  pc: "पीस",
  pcs: "पीस",
  piece: "पीस",
  pieces: "पीस",
  packet: "पैकेट",
  packets: "पैकेट",
  pkt: "पैकेट",
  pkts: "पैकेट",
  pack: "पैकेट",
  dozen: "दर्जन",
  darjan: "दर्जन",
  quintal: "क्विंटल",
};

const EN_UNIT_MAP: Record<string, [string, string]> = {
  kg: ["kilogram", "kilograms"],
  kgs: ["kilogram", "kilograms"],
  kilo: ["kilogram", "kilograms"],
  kilos: ["kilogram", "kilograms"],
  gm: ["gram", "grams"],
  gms: ["gram", "grams"],
  g: ["gram", "grams"],
  ltr: ["liter", "liters"],
  ltrs: ["liter", "liters"],
  l: ["liter", "liters"],
  ml: ["milliliter", "milliliters"],
  pc: ["piece", "pieces"],
  pcs: ["piece", "pieces"],
  pkt: ["packet", "packets"],
  pkts: ["packet", "packets"],
  packet: ["packet", "packets"],
  packets: ["packet", "packets"],
  dozen: ["dozen", "dozen"],
  quintal: ["quintal", "quintals"],
};

function expandUnits(text: string, lang: Lang): string {
  if (lang === "en") {
    let out = text.replace(
      /(\d+(?:\.\d+)?)\s*(kgs?|kilos?|gms?|g|ltrs?|l|ml|pcs?|pkts?|packets?|dozen|quintals?)\b/gi,
      (_m, qty: string, unit: string) => {
        const pair = EN_UNIT_MAP[unit.toLowerCase()];
        if (!pair) return `${qty} ${unit}`;
        return `${qty} ${Number(qty) === 1 ? pair[0] : pair[1]}`;
      },
    );
    out = out.replace(
      /\b(kgs?|gms?|ltrs?|ml|pcs?|pkts?)\b/gi,
      (unit) => EN_UNIT_MAP[unit.toLowerCase()]?.[1] ?? unit,
    );
    // Single-letter unit names inside unit option lists like "(kg, l or pc)"
    out = out.replace(/(?<=\bkilograms?\s*,\s*)(l|g)\b/gi, (u) => (u.toLowerCase() === "l" ? "liters" : "grams"));
    return out;
  }

  let out = text.replace(
    /(\d+(?:\.\d+)?)\s*(kgs?|kilos?|kilograms?|gms?|grams?|g|ltrs?|litres?|liters?|l|ml|milliliters?|millilitres?|pcs?|pieces?|pkts?|packets?|pack|dozen|darjan|quintal)\b/gi,
    (_m, qty: string, unit: string) => {
      const mapped = HI_UNIT_MAP[unit.toLowerCase()];
      if (mapped) return `${qty} ${mapped}`;
      if (unit.toLowerCase() === "g") return `${qty} ग्राम`;
      if (unit.toLowerCase() === "l") return `${qty} लीटर`;
      return `${qty} ${unit}`;
    },
  );

  // Quantity words before single-letter g/l: "aadha l", "do g", "आधा l"
  out = out.replace(
    /(?:^|(?<=[\s,(]))(\baadha|\bpaav|\bek|\bdo|\bteen|\bchaar|\bpaanch|आधा|पाव|एक|दो|तीन|चार|पाँच)\s+(g|l)\b/gi,
    (_m, qtyWord: string, unit: string) => `${qtyWord} ${unit.toLowerCase() === "g" ? "ग्राम" : "लीटर"}`,
  );

  // Unambiguous unit tokens on their own
  out = out.replace(
    /\b(kgs?|kilos?|kilograms?|gms?|grams?|ltrs?|litres?|liters?|ml|milliliters?|millilitres?|pcs?|pieces?|pkts?|packets?|pack|dozen|darjan|quintal)\b/gi,
    (unit) => HI_UNIT_MAP[unit.toLowerCase()] ?? unit,
  );

  // Single-letter g/l inside unit prompt lists like "(kg, l ya pc)" or "(किलो, l या पीस)"
  out = out.replace(/(?<=(?:किलो|ग्राम|पीस)\s*,\s*)(l|g)\b/gi, (u) => (u.toLowerCase() === "l" ? "लीटर" : "ग्राम"));
  return out;
}

const HINGLISH_PHRASES: readonly [RegExp, string][] = [
  [/\bsamajh nahi aaya\b/gi, "समझ नहीं आया"],
  [/\bphir se boliye\b/gi, "फिर से बोलिए"],
  [/\bcancel kar diya\b/gi, "कैंसल कर दिया"],
  [/\bkya likhna hai\b/gi, "क्या लिखना है"],
  [/\baaj ki bikri\b/gi, "आज की बिक्री"],
  [/\baaj ka hisaab\b/gi, "आज का हिसाब"],
  [/\bsave ho gaya\b/gi, "सेव हो गया"],
  [/\bsave karein\b/gi, "सेव करें"],
  [/\bkhul gaya\b/gi, "खुल गया"],
  [/\bnahi mila\b/gi, "नहीं मिला"],
  [/\blikh diya\b/gi, "लिख दिया"],
  [/\blikh doon\b/gi, "लिख दूँ"],
  [/\blikh dun\b/gi, "लिख दूँ"],
  [/\bcash sale\b/gi, "कैश सेल"],
  [/\babhi baaki\b/gi, "अभी बाकी"],
  [/\bnaya khata\b/gi, "नया खाता"],
  [/\bnaya item\b/gi, "नया आइटम"],
  [/\btax rate\b/gi, "टैक्स रेट"],
  [/\bho gaya\b/gi, "हो गया"],
  [/\bho gaye\b/gi, "हो गए"],
  [/\bphir se\b/gi, "फिर से"],
  [/\bhata di\b/gi, "हटा दी"],
  [/\bcold drink\b/gi, "कोल्ड ड्रिंक"],
  [/\bgst-ready\b/gi, "जीएसटी रेडी"],
];

const HINGLISH_WORDS: Record<string, string> = {
  // Core khata & reply vocabulary
  udhaar: "उधार",
  udhar: "उधार",
  udhari: "उधारी",
  baaki: "बाकी",
  baki: "बाकी",
  bakaya: "बकाया",
  rupaye: "रुपये",
  rupya: "रुपया",
  rupees: "रुपये",
  rupee: "रुपया",
  paise: "पैसे",
  paisa: "पैसा",
  haan: "हाँ",
  haa: "हाँ",
  nahi: "नहीं",
  nahin: "नहीं",
  pakka: "पक्का",
  bill: "बिल",
  bills: "बिल्स",
  cash: "कैश",
  nakad: "नकद",
  nagad: "नकद",
  payment: "पेमेंट",
  payments: "पेमेंट्स",
  bhugtan: "भुगतान",
  advance: "एडवांस",
  khata: "खाता",
  khate: "खाते",
  bikri: "बिक्री",
  bika: "बिका",
  hisaab: "हिसाब",
  hisab: "हिसाब",
  rakam: "रकम",
  bhav: "भाव",
  bhaav: "भाव",
  saman: "सामान",
  saaman: "सामान",
  customer: "ग्राहक",
  grahak: "ग्राहक",
  namaste: "नमस्ते",
  boliye: "बोलिए",
  bolein: "बोलें",
  bole: "बोले",
  likhiye: "लिखिए",
  likhna: "लिखना",
  likho: "लिखो",
  naam: "नाम",
  kaun: "कौन",
  kiska: "किसका",
  kiske: "किसके",
  kiski: "किसकी",
  kitna: "कितना",
  kitne: "कितने",
  kitni: "कितनी",
  kya: "क्या",
  kaise: "कैसे",
  kaisa: "कैसा",
  abhi: "अभी",
  aaj: "आज",
  kal: "कल",
  pehle: "पहले",
  baad: "बाद",
  mein: "में",
  se: "से",
  ko: "को",
  ka: "का",
  ki: "की",
  ke: "के",
  hai: "है",
  hain: "हैं",
  ho: "हो",
  hoga: "होगा",
  hogi: "होगी",
  tha: "था",
  thi: "थी",
  the: "थे",
  to: "तो",
  ya: "या",
  aur: "और",
  par: "पर",
  per: "पर",
  ye: "ये",
  yeh: "ये",
  wo: "वो",
  woh: "वो",
  ek: "एक",
  do: "दो",
  teen: "तीन",
  chaar: "चार",
  paanch: "पाँच",
  aadha: "आधा",
  paav: "पाव",
  dedh: "डेढ़",
  dhai: "ढाई",
  sau: "सौ",
  hazaar: "हज़ार",
  hazar: "हज़ार",
  lakh: "लाख",
  crore: "करोड़",
  theek: "ठीक",
  thik: "ठीक",
  sahi: "सही",
  galat: "गलत",
  saaf: "साफ़",
  chahiye: "चाहिए",
  dijiye: "दीजिए",
  karein: "करें",
  karo: "करो",
  kar: "कर",
  diya: "दिया",
  diye: "दिये",
  mila: "मिला",
  mile: "मिले",
  gaya: "गया",
  gaye: "गए",
  naya: "नया",
  nayi: "नई",
  naye: "नये",
  entry: "एंट्री",
  item: "आइटम",
  items: "आइटम्स",
  unit: "यूनिट",
  total: "टोटल",
  balance: "बैलेंस",
  cancel: "कैंसल",
  confirm: "कन्फ़र्म",
  save: "सेव",
  add: "ऐड",
  rate: "रेट",
  tax: "टैक्स",
  discount: "डिस्काउंट",
  number: "नंबर",
  phone: "फ़ोन",
  ready: "रेडी",
  reversal: "रिवर्सल",
  credit: "क्रेडिट",
  shukriya: "शुक्रिया",
  dhanyawad: "धन्यवाद",
  awaaz: "आवाज़",
  internet: "इंटरनेट",
  type: "टाइप",
  samajh: "समझ",
  aaya: "आया",
  koi: "कोई",
  kisi: "किसी",
  kuch: "कुछ",
  sabka: "सबका",
  sabhi: "सभी",
  wahi: "वही",
  yahan: "यहाँ",
  wahan: "वहाँ",
  isliye: "इसलिए",
  lekin: "लेकिन",
  minute: "मिनट",
  gst: "जीएसटी",
  mrp: "एमआरपी",
  upi: "यूपीआई",
  hsn: "एचएसएन",
  // Common kirana items
  atta: "आटा",
  aata: "आटा",
  cheeni: "चीनी",
  chini: "चीनी",
  chawal: "चावल",
  tel: "तेल",
  dal: "दाल",
  daal: "दाल",
  doodh: "दूध",
  dudh: "दूध",
  namak: "नमक",
  sabun: "साबुन",
  saabun: "साबुन",
  chai: "चाय",
  chay: "चाय",
  patti: "पत्ती",
  masala: "मसाला",
  haldi: "हल्दी",
  mirch: "मिर्च",
  mirchi: "मिर्ची",
  dhaniya: "धनिया",
  jeera: "जीरा",
  besan: "बेसन",
  maida: "मैदा",
  suji: "सूजी",
  sooji: "सूजी",
  poha: "पोहा",
  ghee: "घी",
  paneer: "पनीर",
  dahi: "दही",
  makkhan: "मक्खन",
  anda: "अंडा",
  ande: "अंडे",
  bread: "ब्रेड",
  biscuit: "बिस्कुट",
  maggi: "मैगी",
  surf: "सर्फ़",
  shampoo: "शैंपू",
  toothpaste: "टूथपेस्ट",
  paste: "पेस्ट",
  brush: "ब्रश",
  agarbatti: "अगरबत्ती",
  maachis: "माचिस",
  machis: "माचिस",
  mombatti: "मोमबत्ती",
  gud: "गुड़",
  shakar: "शक्कर",
  shakkar: "शक्कर",
  kaju: "काजू",
  badam: "बादाम",
  kishmish: "किशमिश",
  moongfali: "मूँगफली",
  aloo: "आलू",
  pyaaz: "प्याज़",
  pyaj: "प्याज़",
  tamatar: "टमाटर",
  matar: "मटर",
  rajma: "राजमा",
  chana: "चना",
  moong: "मूँग",
  toor: "तूर",
  arhar: "अरहर",
  urad: "उड़द",
  masoor: "मसूर",
  sarson: "सरसों",
  nariyal: "नारियल",
  nimbu: "नींबू",
  adrak: "अदरक",
  lahsun: "लहसुन",
  butter: "बटर",
  paani: "पानी",
  pani: "पानी",
  botal: "बोतल",
  bottle: "बोतल",
  thaila: "थैला",
  thaili: "थैली",
  dabba: "डब्बा",
  dibba: "डिब्बा",
  pudina: "पुदीना",
};

const HINGLISH_WORD_RE = new RegExp(`\\b(${Object.keys(HINGLISH_WORDS).join("|")})\\b`, "gi");

function transliterateHinglish(text: string): string {
  let out = text;
  for (const [pattern, replacement] of HINGLISH_PHRASES) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(HINGLISH_WORD_RE, (word) => HINGLISH_WORDS[word.toLowerCase()] ?? word);
}

function stripClutter(text: string): string {
  return text
    .replace(/[*_`~#|]+/g, "")
    .replace(/[·•]+/g, " ")
    .replace(/…+|\.{3,}/g, " ")
    .replace(/[—–→]+|->/g, ", ");
}

/**
 * Normalizes Lekhni reply text for natural TTS playback in Hindi, Hinglish, or English.
 */
export function normalizeForSpeech(text: string, lang: Lang): string {
  let out = normalizeDigits(text);
  out = stripClutter(out);
  out = expandCurrency(out, lang);
  // Strip Indian/international grouping commas inside numbers ("1,20,000" -> "120000")
  out = out.replace(/(?<=\d),(?=\d)/g, "");
  // Percentages
  out = out.replace(/(\d+(?:\.\d+)?)\s*%/g, lang === "en" ? "$1 percent" : "$1 प्रतिशत");
  out = expandUnits(out, lang);

  if (lang === "hi" || lang === "hinglish") {
    out = transliterateHinglish(out);
  }

  return out
    .replace(/\s+/g, " ")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(/\s+([,.?!।])/g, "$1")
    .replace(/^[,\s]+|[,\s]+$/g, "")
    .trim();
}
