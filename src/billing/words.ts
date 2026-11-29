// K07 §1. Amount in words for bills, Indian English with lakh and crore grouping.
// Pure integer arithmetic; paise values are spoken as "and fifty paise".

import { assertPaise } from "../domain/money";

const ONES = [
  "", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function below100(n: number): string {
  if (n < 20) return ONES[n];
  const o = n % 10;
  return o === 0 ? TENS[Math.floor(n / 10)] : `${TENS[Math.floor(n / 10)]} ${ONES[o]}`;
}

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  if (h === 0) return below100(r);
  const head = `${ONES[h]} hundred`;
  return r === 0 ? head : `${head} ${below100(r)}`;
}

/** Lowercase words for a whole rupee amount >= 1 (crore may exceed 99, so it recurses). */
function indianWords(n: number): string {
  const crore = Math.floor(n / 10_000_000);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  const thousand = Math.floor((n % 100_000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (crore > 0) parts.push(`${indianWords(crore)} crore`);
  if (lakh > 0) parts.push(`${below100(lakh)} lakh`);
  if (thousand > 0) parts.push(`${below100(thousand)} thousand`);
  if (rest > 0) parts.push(below1000(rest));
  return parts.join(" ");
}

/** e.g. 12000 → "One hundred twenty rupees only"; 15 → "One rupee and fifty paise only" for 115 paise. */
export function amountInWords(paise: number): string {
  assertPaise(paise);
  if (paise < 0) throw new RangeError("amount in words needs a non-negative amount");
  const rupees = Math.floor(paise / 100);
  const p = paise % 100;
  const parts: string[] = [];
  if (rupees > 0 || p === 0) {
    const words = rupees === 0 ? "zero" : indianWords(rupees);
    parts.push(`${words} ${rupees === 1 ? "rupee" : "rupees"}`);
  }
  if (p > 0) parts.push(rupees > 0 ? `and ${below100(p)} paise` : `${below100(p)} paise`);
  const text = `${parts.join(" ")} only`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
