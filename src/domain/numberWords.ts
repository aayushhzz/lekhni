// K02 §2. Converts Indian number words into integer paise.
// Tables cover 1–99 (common Roman spellings), 1–10 and a few more in Devanagari, the scales
// sau / hazaar / lakh / crore, and the fractions dedh / dhai / sawa / paune.
// Regional spellings vary: expand the tables from pilot data (K04 scenarios), never by guessing.

const SMALL: [string, number][] = [
  ["ek", 1], ["eik", 1], ["do", 2], ["teen", 3], ["chaar", 4], ["char", 4], ["paanch", 5], ["panch", 5],
  ["chhah", 6], ["chhe", 6], ["saat", 7], ["aath", 8], ["nau", 9], ["das", 10],
  ["gyarah", 11], ["barah", 12], ["terah", 13], ["chaudah", 14], ["pandrah", 15], ["solah", 16],
  ["satrah", 17], ["atharah", 18], ["unnis", 19], ["bees", 20],
  ["ikkis", 21], ["bais", 22], ["teis", 23], ["chaubis", 24], ["pachchis", 25], ["chhabbis", 26],
  ["sattais", 27], ["atthais", 28], ["unatis", 29], ["tees", 30], ["iktees", 31], ["battis", 32],
  ["taintis", 33], ["chautis", 34], ["paintis", 35], ["chhattis", 36], ["saintis", 37], ["adtis", 38],
  ["untalis", 39], ["chalis", 40], ["iktalis", 41], ["bayalis", 42], ["taitalis", 43], ["chavalis", 44],
  ["paintalis", 45], ["chhiyalis", 46], ["saintalis", 47], ["adtalis", 48], ["unchas", 49], ["pachas", 50],
  ["ikyavan", 51], ["bavan", 52], ["tirpan", 53], ["chauvan", 54], ["pachpan", 55], ["chhappan", 56],
  ["sattavan", 57], ["atthavan", 58], ["unsath", 59], ["saath", 60], ["iksath", 61], ["basath", 62],
  ["tirsath", 63], ["chausath", 64], ["painsath", 65], ["chhiyasath", 66], ["sadsath", 67], ["adsath", 68],
  ["unhattar", 69], ["sattar", 70], ["ikhattar", 71], ["bahattar", 72], ["tihattar", 73], ["chauhattar", 74],
  ["pachhattar", 75], ["chhihattar", 76], ["satahattar", 77], ["athhattar", 78], ["unasi", 79], ["assi", 80],
  ["ikyasi", 81], ["bayasi", 82], ["tiraasi", 83], ["chauraasi", 84], ["pachasi", 85], ["chhiyasi", 86],
  ["sattasi", 87], ["atthasi", 88], ["nawasi", 89], ["nabbe", 90], ["ikyanave", 91], ["bayanave", 92],
  ["tiranave", 93], ["chauranave", 94], ["pachanave", 95], ["chhiyanave", 96], ["sattanave", 97],
  ["atthanave", 98], ["ninyanave", 99],
];

const DEVANAGARI: [string, number][] = [
  ["एक", 1], ["दो", 2], ["तीन", 3], ["चार", 4], ["पांच", 5], ["पाँच", 5], ["छह", 6], ["सात", 7],
  ["आठ", 8], ["नौ", 9], ["दस", 10], ["बीस", 20], ["पचास", 50],
];

const SCALES: [string, number][] = [
  ["sau", 100], ["सौ", 100],
  ["hazaar", 1000], ["hazar", 1000], ["हज़ार", 1000], ["हजार", 1000],
  ["lakh", 100000], ["lac", 100000], ["लाख", 100000],
  ["crore", 10000000], ["करोड़", 10000000], ["करोड", 10000000],
];

const FRACTIONS: [string, number][] = [
  ["dedh", 1.5], ["derh", 1.5], ["डेढ़", 1.5],
  ["dhai", 2.5], ["ढाई", 2.5],
  ["sawa", 1.25], ["सवा", 1.25],
];

const PAUNE = new Set(["paune", "पौने"]);
const FILLER = new Set(["rupaye", "rupye", "rupees", "rupya", "rs", "रुपये", "रुपए", "रुपया"]);

const NUM = new Map<string, number>([...SMALL, ...DEVANAGARI]);
const SCALE = new Map<string, number>(SCALES);
const FRACTION = new Map<string, number>(FRACTIONS);

type Tok =
  | { k: "num"; v: number }
  | { k: "frac"; v: number }
  | { k: "scale"; v: number }
  | { k: "paune" };

function lex(text: string): Tok[] | null {
  const out: Tok[] = [];
  const words = text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[,।.₹]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !FILLER.has(w));
  for (const w of words) {
    if (PAUNE.has(w)) out.push({ k: "paune" });
    else if (NUM.has(w)) out.push({ k: "num", v: NUM.get(w) ?? 0 });
    else if (FRACTION.has(w)) out.push({ k: "frac", v: FRACTION.get(w) ?? 0 });
    else if (SCALE.has(w)) out.push({ k: "scale", v: SCALE.get(w) ?? 0 });
    else return null;
  }
  return out;
}

/**
 * Words → paise, or null when the phrase is not an amount we can state exactly.
 *
 * Strict grammar (review fix). A phrase is a run of groups:
 *   group   := paune? multiplier? scale          multiplier = a number 1–99, or a fraction word
 *   - the first group may omit the multiplier ("sau" = 100)
 *   - later groups must have a multiplier, and their scale must be smaller than the one before
 *   - a fraction word must be directly followed by a scale ("dedh sau", "dhai lakh")
 *   - a final plain number 1–99 may follow ("ek sau das" = 110)
 *   - "paune do" with no scale is allowed only as the whole phrase (1.75)
 * Anything else returns null, and the caller asks the shopkeeper (K04, never guess).
 */
export function wordsToPaise(text: string): number | null {
  const toks = lex(text);
  if (!toks || toks.length === 0) return null;

  let i = 0;
  let total = 0;
  let groups = 0;
  let lastScale = Infinity;
  let subscaleConsumed = false;

  while (i < toks.length) {
    if (subscaleConsumed) return null;

    let paune = false;
    if (toks[i]?.k === "paune") {
      if (groups > 0) return null; // "ek hazaar paune do sau" is garbled
      paune = true;
      i++;
    }

    let mult: { k: "num" | "frac"; v: number } | undefined;
    const m = toks[i];
    if (m && (m.k === "num" || m.k === "frac")) {
      mult = m;
      i++;
    }

    const s = toks[i];
    if (s && s.k === "scale") {
      i++;
      if (mult?.k === "frac" && paune) return null;
      if (s.v >= lastScale) return null; // scales must strictly descend: "hazaar lakh", "sau sau" are refused
      if (!mult && groups > 0) return null; // "lakh sau" has no multiplier after the first group
      const factor = mult ? mult.v : 1;
      const quarter = paune ? s.v / 4 : 0; // "paune do sau" = 200 − 25
      total += factor * s.v - quarter;
      lastScale = s.v;
      groups++;
      if (paune || mult?.k === "frac") subscaleConsumed = true;
      continue;
    }

    if (paune) {
      // "paune do" (1.75) is the only paune form without a scale, and only as the whole phrase.
      const whole = mult?.k === "num" ? mult.v : null;
      if (whole === null || groups > 0 || i !== toks.length) return null;
      total += whole - 0.25;
      groups++;
      break;
    }

    if (mult?.k === "num" && i === toks.length) {
      total += mult.v; // a final plain number
      groups++;
      break;
    }
    return null; // a bare fraction, two numbers side by side, a trailing paune, etc.
  }

  if (groups === 0 || total <= 0) return null;
  const paise = total * 100;
  const rounded = Math.round(paise);
  if (Math.abs(paise - rounded) > 1e-9 || !Number.isSafeInteger(rounded)) return null;
  return rounded;
}

/** True for any token that can be part of a spoken amount or quantity (digits are checked by the caller). */
export function isNumberToken(t: string): boolean {
  const n = t.normalize("NFC");
  return NUM.has(n) || SCALE.has(n) || FRACTION.has(n) || PAUNE.has(n);
}

/** The value of one number word (1–99 or a fraction word), or null. */
export function wordValue(t: string): number | null {
  const n = t.normalize("NFC");
  return NUM.get(n) ?? FRACTION.get(n) ?? null;
}

/** The value of one scale word (sau, hazaar, lakh, crore), or null. */
export function scaleValue(t: string): number | null {
  return SCALE.get(t.normalize("NFC")) ?? null;
}
