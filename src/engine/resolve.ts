// K05 §2–3. Customer and item matching. Matching never merges two customers (C3) and never invents a rate.
import { computeLine } from "../domain/tax";
import { wordsToPaise } from "../domain/numberWords";
import type { Customer, Item } from "./types";

// Honorifics are ignored when matching names (C2): "Sharma ji" = "Sharma".
const HONORIFICS = new Set(["ji", "jee", "shri", "shriman", "smt", "mr", "mrs", "ms", "bhai", "bhaiya", "didi", "sahab", "uncle", "aunty", "bhabhi", "ben", "जी", "श्री", "भाई", "दीदी"]);
// Words that answer a question without being a name.
const ANSWER_STOP = new Set(["haan", "ha", "ji", "wala", "wali", "wale", "ka", "ki", "ke", "ko", "se", "yes", "ok", "theek", "sahi"]);

export function nameTokens(name: string): string[] {
  return name.normalize("NFC").toLowerCase().replace(/[.,]/g, " ").split(/\s+/).filter((w) => w !== "" && !HONORIFICS.has(w));
}

const sameSet = (a: string[], b: string[]) => {
  const x = [...new Set(a)].sort();
  const y = [...new Set(b)].sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

/**
 * C2/C3: an exact name match wins over a partial one, so "Sharma" picks a customer named "Sharma" over
 * "Ramesh Sharma". Several results means the caller must ask (C3).
 */
export function matchCustomers(customers: Customer[], name: string): Customer[] {
  const q = nameTokens(name);
  if (q.length === 0) return [];
  // The name and each alias are tried; a customer matches if any of them fits.
  const forms = (c: Customer) => [c.name, ...(c.aliases ?? [])].map(nameTokens);
  const exact = customers.filter((c) => forms(c).some((ct) => sameSet(ct, q)));
  if (exact.length > 0) return exact;
  return customers.filter((c) => forms(c).some((ct) => q.every((w) => ct.includes(w))));
}

export function findItem(items: Item[], name: string): Item | null {
  const q = nameTokens(name);
  if (q.length === 0) return null;
  return (
    items.find((i) => sameSet(nameTokens(i.name), q) || i.aliases.some((a) => sameSet(nameTokens(a), q))) ?? null
  );
}

/**
 * Answer to a "which customer?" question: a number from the list, a name, or the last four phone digits.
 * Returns a customer id only when exactly one candidate fits.
 */
export function pickAnswer(customers: Customer[], candidateIds: string[], text: string): string | null {
  const cands = candidateIds.map((id) => customers.find((c) => c.id === id)).filter((c): c is Customer => c !== undefined);
  const trimmed = text.trim();
  if (/^\d+$/.test(trimmed)) return cands[Number(trimmed) - 1]?.id ?? null;
  const q = nameTokens(text).filter((w) => !ANSWER_STOP.has(w));
  if (q.length > 0) {
    const hits = cands.filter((c) => q.every((w) => nameTokens(c.name).includes(w)));
    return hits.length === 1 ? hits[0].id : null;
  }
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length >= 4) {
    const hits = cands.filter((c) => c.phoneLast4 !== null && digits.endsWith(c.phoneLast4));
    return hits.length === 1 ? hits[0].id : null;
  }
  return null;
}

/**
 * Price per sold unit (integer paise) whose line total, with tax, equals `totalPaise` exactly.
 * Returns null when no whole-paise price gives that total. The engine asks instead of rounding (P4, L4).
 */
export function solvePrice(totalPaise: number, qtyBase: number, perUnitBase: number, rate: number | null): number | null {
  if (!Number.isSafeInteger(totalPaise) || totalPaise <= 0 || qtyBase <= 0 || perUnitBase <= 0) return null;
  const preTax = rate !== null && rate > 0 ? (totalPaise * 100) / (100 + rate) : totalPaise;
  const guess = Math.round((preTax * perUnitBase) / qtyBase);
  for (let d = -3; d <= 3; d++) {
    const p = guess + d;
    if (p < 0) continue;
    const line = computeLine({ qtyBase, perUnitBase, unitPricePaise: p, taxRatePercent: rate, intraState: true });
    if (line.linePaise === totalPaise) return p;
  }
  return null;
}

const RUPEE_STRIP = /\b(?:rupaye|rupye|rupees|rupee|rupya|rs)\b|रुपये|रुपए|रुपया/gi;

/** An amount said in a reply: exact decimal/integer rupees (up to 2 places) or number words. Null if ambiguous/invalid. */
export function parseAmount(text: string): number | null {
  const norm = text
    .normalize("NFC")
    .replace(/[०-९]/g, (ch) => String(ch.charCodeAt(0) - 0x0966))
    .replace(/(\d),(?=\d)/g, "$1")
    .replace(/₹/g, " ")
    .replace(RUPEE_STRIP, " ")
    .trim();
  if (!norm || /-/.test(norm)) return null;

  const numMatches = norm.match(/\d+(?:\.\d+)?/g);
  if (numMatches) {
    if (numMatches.length !== 1) return null; // multiple numbers → ambiguous
    const tok = numMatches[0];
    const [whole, frac = ""] = tok.split(".");
    if (frac.length > 2) return null; // >2 decimal places → ambiguous
    const paise = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
    return paise > 0 && Number.isSafeInteger(paise) ? paise : null;
  }
  return wordsToPaise(norm);
}
