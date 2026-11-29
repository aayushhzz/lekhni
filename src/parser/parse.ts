// K04. Rule-based parser: one utterance (typed or dictated) → one Command. No model call, no I/O, no clock.
// Rules, in order: short yes/no, correction, undo, greeting, daily total, owed list, balance query,
// payment, sale, else unknown. Anything uncertain returns `clarify`, never a guessed value (rule P4).
import { isNumberToken, scaleValue, wordValue, wordsToPaise } from "../domain/numberWords";
import { QUANTITY_WORDS, unitInfo } from "../domain/units";
import type { Command, ItemPart } from "./types";

const YES = new Set(["haan", "haa", "ha", "ji", "sahi", "theek", "thik", "ok", "okay", "yes", "yeah", "correct", "हाँ", "हां", "जी", "सही", "ठीक"]);
const NO = new Set(["nahi", "nahin", "na", "galat", "no", "nope", "नहीं", "ना", "गलत"]);
const GREET = new Set(["namaste", "namaskar", "hello", "hi", "suno", "नमस्ते"]);
const UNDO_WORDS = new Set(["hata", "hatao", "undo", "cancel", "pichli"]);
const CUSTOMER_MARK = new Set(["ko", "को", "ne", "ने"]);
const BALANCE_MARK = new Set(["ka", "ki", "ke", "का", "की", "के"]);
const CREDIT = new Set(["udhaar", "udhar", "udhari", "baaki", "credit", "likh", "उधार", "बाकी", "उधारी"]);
const CASH = new Set(["cash", "nakad", "nagad", "नकद", "कैश"]);
const PAYMENT_VERB = new Set(["diye", "diya", "paid", "payment", "wapas", "mile", "दिए", "दिया", "दिये", "मिले", "वापस", "भुगतान"]);
const PER = new Set(["per", "bhav", "rate", "dar"]);
const BALANCE_WORDS = new Set(["balance", "bakaya", "बकाया"]);
const OWED = new Set(["kiska", "kiske", "sabka", "sabhi", "list"]);
const TOTAL_WORDS = new Set(["total", "kitna", "kitne", "hisaab", "bika", "bikri"]);
const RUPEE = new Set(["rupaye", "rupees", "rupee", "rupya", "rs", "रुपये", "रुपए", "रुपया"]);
const FILLER = new Set([
  "hai", "hain", "mujhe", "mera", "meri", "chahiye", "aur", "batao", "bata", "kitna", "kaisa", "kaisi",
  "karo", "kar", "banwana", "dena", "lo", "bhi", "aaj", "kal", "last", "wali", "entry", "sabka", "kiska",
]);

const isDecimal = (t: string) => /^\d+(?:\.\d+)?$/.test(t);
const isNum = (t: string) => isDecimal(t) || isNumberToken(t) || QUANTITY_WORDS.has(t);

/** Converts Devanagari digits ०–९ to ASCII 0–9 (K04 §2 rule 1). */
function normaliseDigits(text: string): string {
  return text.normalize("NFC").replace(/[०-९]/g, (ch) => String(ch.charCodeAt(0) - 0x0966));
}

/** Splits the utterance into words, keeping the original spelling for names and preserving decimal points. */
function tokenize(text: string): string[] {
  return normaliseDigits(text)
    .replace(/(\d),(?=\d)/g, "$1") // 2,50,000 → 250000
    .replace(/₹/g, " ")
    .replace(/(?<!\d)\.|\.(?!\d)/g, " ") // keep decimal points between digits ("1.5", "12.50")
    .replace(/[,;:!?।]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/** Exact conversion of a positive decimal rupee token (up to 2 decimal places) to integer paise. */
function decimalRupeesToPaise(token: string, scale = 1): number | null {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(token);
  if (!m) return null;
  const whole = m[1];
  const frac = m[2] ?? "";
  if (scale === 1 && frac.length > 2) return null; // K04 §3: >2 decimal places → clarify
  const scaleFactor = BigInt(scale) * 100n;
  const den = 10n ** BigInt(frac.length);
  const num = BigInt(whole + frac) * scaleFactor;
  if (num <= 0n || num % den !== 0n) return null;
  const paise = Number(num / den);
  return Number.isSafeInteger(paise) ? paise : null;
}

/** A maximal run of number tokens: [start, end). */
function numberRuns(low: string[]): { start: number; end: number }[] {
  const runs: { start: number; end: number }[] = [];
  let i = 0;
  while (i < low.length) {
    if (isNum(low[i])) {
      const start = i;
      while (i < low.length && isNum(low[i])) i++;
      runs.push({ start, end: i });
    } else {
      i++;
    }
  }
  return runs;
}

/** Tokens of a number run → positive integer paise, or null when not exact (P4). */
function amountPaise(toks: string[]): number | null {
  if (toks.length === 1 && isDecimal(toks[0])) return decimalRupeesToPaise(toks[0]);
  if (toks.length === 2 && isDecimal(toks[0]) && !isDecimal(toks[1])) {
    const sc = scaleValue(toks[1]);
    return sc === null ? null : decimalRupeesToPaise(toks[0], sc);
  }
  if (toks.some(isDecimal)) return null;
  return wordsToPaise(toks.join(" "));
}

/** Quantity tokens → positive number in the unit the shopkeeper said ("aadha" = 0.5, "1.5" = 1.5, "do" = 2). */
function quantityValue(toks: string[]): number | null {
  if (toks.length === 1) {
    const t = toks[0];
    if (isDecimal(t)) {
      const v = Number(t);
      return Number.isFinite(v) && v > 0 ? v : null;
    }
    const q = QUANTITY_WORDS.get(t);
    if (q !== undefined) return q;
    const w = wordValue(t);
    if (w !== null) return w;
  }
  const paise = amountPaise(toks);
  return paise === null ? null : paise / 100;
}

export function parse(text: string): Command {
  const words = tokenize(text);
  const low = words.map((w) => w.toLowerCase());
  if (low.length === 0) return { intent: "unknown", text };

  const has = (set: Set<string>) => low.some((w) => set.has(w));
  const runs = numberRuns(low);
  const n = low.length;

  // 1. A short answer on its own.
  if (n <= 3 && runs.length === 0 && (YES.has(low[0]) || NO.has(low[0]))) {
    return { intent: YES.has(low[0]) ? "yes" : "no" };
  }

  // 2. "nahi, 110 rupaye": a correction of the pending amount.
  if (NO.has(low[0]) && runs.length > 0) {
    if (runs.length !== 1) return clarify("Kaun sa amount sahi hai? Ek-ek karke boliye.", "ambiguous_amount");
    const paise = amountPaise(low.slice(runs[0].start, runs[0].end));
    return paise === null
      ? clarify("Amount samajh nahi aaya, phir se boliye.", "ambiguous_amount")
      : { intent: "correction", amountPaise: paise };
  }

  // 3. Undo.
  if (has(UNDO_WORDS) || (low.includes("last") && low.includes("entry"))) return { intent: "undo" };

  // 4. Greeting.
  if (n <= 3 && GREET.has(low[0])) return { intent: "greeting" };

  // 5. Today's total.
  if (low.includes("aaj") && has(TOTAL_WORDS)) return { intent: "query_daily_total" };

  // 6. Who owes what.
  if (has(OWED)) return { intent: "query_owed_list" };

  // 7. One customer's balance: "Sharma ji ka balance batao", "Sharma ji ka kitna baaki hai".
  const isCustomerBalanceQuery =
    has(BALANCE_WORDS) ||
    (runs.length === 0 && has(BALANCE_MARK) && (low.includes("baaki") || low.includes("बाकी") || (low.includes("kitna") && !low.includes("aaj"))));
  if (isCustomerBalanceQuery) {
    const mark = low.findIndex((w) => BALANCE_MARK.has(w));
    if (mark <= 0) return clarify("Kis customer ka balance chahiye?", "unclear_customer");
    return { intent: "query_balance", customer: words.slice(0, mark).join(" ") };
  }

  // Shared facts for the money intents.
  const unitIdx = low.findIndex((w) => unitInfo(w) !== null);
  const unit = unitIdx >= 0 ? unitInfo(low[unitIdx]) : null;
  const qtyRun = unitIdx >= 0 ? runs.find((r) => r.end === unitIdx) : undefined;
  const amountRuns = runs.filter((r) => r !== qtyRun);
  const markIdx = low.findIndex((w) => CUSTOMER_MARK.has(w));
  const customerWords = markIdx > 0 ? words.slice(0, markIdx) : [];
  const customer = customerWords.length > 0 && !customerWords.some((_, i) => isNum(low[i])) ? customerWords.join(" ") : null;

  // 8. Payment received: "Ramesh ne 500 rupaye diye".
  if (has(PAYMENT_VERB) && amountRuns.length > 0) {
    if (amountRuns.length > 1) return clarify("Kitne rupaye mile? Ek hi amount boliye.", "ambiguous_amount");
    if (customer === null) return clarify("Kis customer ne payment diya?", "unclear_customer");
    const paise = amountPaise(low.slice(amountRuns[0].start, amountRuns[0].end));
    if (paise === null) return clarify("Amount samajh nahi aaya, phir se boliye.", "ambiguous_amount");
    return { intent: "payment", customer, amountPaise: paise, confidence: confidenceOf(low, amountRuns[0]) };
  }

  // 9. Sale. Needs a unit or an amount; a bare sentence is unknown.
  if (unit === null && amountRuns.length === 0) return { intent: "unknown", text: words.join(" ") };
  if (amountRuns.length > 1) {
    return low.includes("aur")
      ? clarify("Ek baar mein ek hi bill boliye. Pehle wala bataiye.", "two_sales_in_one")
      : clarify("Kaun sa amount hai? Ek-ek karke boliye.", "ambiguous_amount");
  }
  // "chawal 60 rupaye kilo" could mean ₹60 for the lot or ₹60 per kilo: never guess (P5).
  const amountBeforeUnit = amountRuns.length === 1 && unitIdx >= 0 && amountRuns[0].start < unitIdx;
  if (amountRuns.length === 1 && (amountBeforeUnit && !qtyRun || has(PER))) {
    return clarify("Yeh ₹ poore saman ka hai, ya ek kilo ka bhav?", "ambiguous_total_or_per_unit");
  }
  // Without a unit, an amount must be named as rupees, or it could be a quantity.
  if (unit === null && amountRuns.length > 0 && !has(RUPEE)) {
    return clarify("Kitne rupaye ka bill hai?", "ambiguous_amount");
  }

  let qty: number | null = null;
  if (qtyRun) {
    qty = quantityValue(low.slice(qtyRun.start, qtyRun.end));
    if (qty === null) return clarify("Quantity samajh nahi aayi, kitna lena hai?", "ambiguous_amount");
  }
  let amount: number | null = null;
  if (amountRuns.length === 1) {
    amount = amountPaise(low.slice(amountRuns[0].start, amountRuns[0].end));
    if (amount === null) return clarify("Amount samajh nahi aaya, phir se boliye.", "ambiguous_amount");
  }

  // Item: the candidate word nearest to the unit (or the amount), outside the customer name.
  const anchor = unitIdx >= 0 ? unitIdx : (amountRuns[0]?.start ?? 0);
  let item: string | null = null;
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    if (markIdx > 0 && i < markIdx) continue;
    const w = low[i];
    if (isNum(w) || unitInfo(w) !== null || RUPEE.has(w) || CUSTOMER_MARK.has(w) || BALANCE_MARK.has(w)) continue;
    if (CREDIT.has(w) || CASH.has(w) || PAYMENT_VERB.has(w) || PER.has(w) || FILLER.has(w) || YES.has(w) || NO.has(w) || GREET.has(w)) continue;
    const d = Math.abs(i - anchor);
    if (d < best) {
      best = d;
      item = words[i];
    }
  }
  if (item === null) return clarify("Kaun sa saman hai?", "missing_item");

  const credit = has(CREDIT) ? true : has(CASH) ? false : customer !== null ? null : false;
  const part: ItemPart = { name: item, qty, unit: unit?.canonical ?? null };
  const confidence = amountRuns.length === 1 ? confidenceOf(low, amountRuns[0]) : "high";
  return { intent: "sale", customer, items: [part], amountPaise: amount, credit, confidence };
}

/** K04 §4: a combined number-word amount ("dedh sau") is low confidence; digits and one word are high. */
function confidenceOf(low: string[], run: { start: number; end: number }): "high" | "low" {
  const combined = run.end - run.start > 1 && !low.slice(run.start, run.end).some(isDecimal);
  return combined ? "low" : "high";
}

function clarify(question: string, reason: Extract<Command, { intent: "clarify" }>["reason"]): Command {
  return { intent: "clarify", question, reason };
}
