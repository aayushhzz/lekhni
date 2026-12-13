// K30: voice entry for cash on hand, payables and promised payments. Spec: specs/K30-voice-cash-payable-promise.md.
// Pure: no DOM, no clock (now is passed in), no writes. The app writes only after the owner says haan.
import { istDay } from "../briefing/briefing";
import { formatINR } from "../domain/money";
import { wordsToPaise } from "../domain/numberWords";
import { proposeCommitment } from "../problems/commitments";

export type EntryProposal =
  | { kind: "cash.set"; paise: number }
  | { kind: "payable.add"; label: string; amountPaise: number; dueDate: string }
  | { kind: "promise.record"; customerId: string; customerName: string; promisedOn: string };

export type ClarifyReason =
  | "payable_amount" | "payable_label" | "payable_date"
  | "promise_client_none" | "promise_client_many" | "promise_date";

export type EntryParse = { kind: "proposal"; proposal: EntryProposal } | { kind: "clarify"; reason: ClarifyReason };

export interface EntryContext {
  customers: { id: string; name: string }[];
  now: string; // ISO time, passed in
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const CASH_WORD = /\bcash\b|नकद/i;
const PAYABLE_WORD = /\b(bill|payable|kharcha|kiraya|rent|bijli|salary|tax|supplier)\b/i;
const PROMISE_WORD = /\b(denge|dengi|dega|degi|payenge|paayenge|dene)\b/i;
// Sale and credit words mean the sentence is a sale, not a cash set or a payable.
const SALE_WORD = /\b(sale|bikri|bech\w*|udhaar|payment|kg|gram|gm|ltr|litre|packet|pc|nos|liya|liye|diya|diye)\b/i;

const DAY_WORDS: Record<string, number> = {
  ek: 1, do: 2, teen: 3, char: 4, paanch: 5, panch: 5, chhe: 6, che: 6, saat: 7, aath: 8, nau: 9, das: 10,
  gyarah: 11, barah: 12, terah: 13, chaudah: 14, pandrah: 15, solah: 16, satrah: 17, atharah: 18, unnis: 19,
  bees: 20, ikkis: 21, bais: 22, teis: 23, chaubis: 24, pachis: 25, chhabbis: 26, sattais: 27, attais: 28,
  untis: 29, tees: 30, iktees: 31,
};

// Words that are never the amount, the label or the customer's name.
const FILLER = new Set([
  "cash", "hai", "hain", "h", "rakha", "rakhe", "rakhein", "rakho", "ho", "hua", "mein", "me", "ka", "ki", "ke",
  "tarikh", "tak", "kal", "aaj", "rupaye", "rupees", "rs", "ko", "ne", "se", "ji", "sau", "hazaar", "hazar", "lakh",
  "crore", "payable", "kharcha", "karo", "karein", "dena", "dene",
]);
const NAME_STOP = new Set([
  "ji", "ka", "ki", "ke", "ko", "ne", "hai", "denge", "dengi", "dega", "degi", "tarikh", "tak", "kal", "aaj",
  "payment", "paise", "karenge", "karega", "bola", "mein", "payenge", "dene",
]);

const ymd = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** The next date with this day of the month, counted in IST. A day that has passed means next month. */
function nextDayOfMonth(day: number, now: string): string | null {
  if (day < 1 || day > 31) return null;
  const [y0, m0, d0] = istDay(now).split("-").map(Number);
  let y = y0;
  let m = m0;
  if (day < d0) {
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  if (day > daysIn(y, m)) return null;
  return ymd(y, m, day);
}

/** Finds a due or promised date and returns the text without it. `invalid` means a date was said but cannot be used. */
function extractDate(text: string, now: string): { iso: string | null; invalid: boolean; rest: string } {
  const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text);
  if (iso) return { iso: iso[1], invalid: false, rest: text.replace(iso[0], " ") };
  const day = /\b(\d{1,2}|\p{L}+)\s+(?:tarikh|taarikh|tareekh)(?:\s+(?:ko|tak|se))?\b/iu.exec(text);
  if (day) {
    const tok = day[1].toLowerCase();
    const n = /^\d+$/.test(tok) ? Number(tok) : DAY_WORDS[tok];
    const next = n === undefined ? null : nextDayOfMonth(n, now);
    return { iso: next, invalid: next === null, rest: text.replace(day[0], " ") };
  }
  const word = /\b(aaj|kal)\b(?:\s+tak)?/i.exec(text);
  if (word) {
    const today = istDay(now);
    const iso2 = word[1].toLowerCase() === "kal" ? addDays(today, 1) : today;
    return { iso: iso2, invalid: false, rest: text.replace(word[0], " ") };
  }
  return { iso: null, invalid: false, rest: text };
}

/** Rupees in digits ("5,000", "5000.50") or number words ("paanch hazaar"), as paise. Null when neither is found. */
function amountPaise(text: string): number | null {
  const digits = /(\d{1,3}(?:,\d{2,3})+|\d+)(?:\.(\d{1,2}))?/.exec(text.replace(/₹/g, " "));
  if (digits) {
    const rupees = Number(digits[1].replace(/,/g, ""));
    if (!Number.isSafeInteger(rupees) || rupees <= 0 || rupees > 100_000_000) return null; // ₹10 crore ceiling
    return rupees * 100 + Number(((digits[2] ?? "") + "00").slice(0, 2));
  }
  const words = text.toLowerCase().split(/[^\p{L}]+/u).filter((t) => t !== "" && !FILLER.has(t)).join(" ");
  return words === "" ? null : wordsToPaise(words);
}

/** The label is what is left once the amount, the date and the filler words are gone. */
function labelOf(text: string): string {
  return text
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}]/gu, ""))
    .filter((t) => t !== "" && !FILLER.has(t.toLowerCase()) && !/^\d+$/.test(t) && !DAY_WORDS[t.toLowerCase()])
    .join(" ")
    .trim();
}

const tokensOf = (s: string) => s.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];

/** A client matches when a significant word of their name is said. Used for promises only, never for a sale. */
function matchCustomers(text: string, customers: { id: string; name: string }[]): { id: string; name: string }[] {
  const words = new Set(tokensOf(text));
  return customers.filter((c) => tokensOf(c.name).some((w) => w.length >= 3 && !NAME_STOP.has(w) && words.has(w)));
}

/**
 * Reads a voice phrase as one of the three K30 entries. Returns null when the phrase is not an entry at all,
 * so the normal sale or query path takes it. Returns clarify when it is an entry but something is missing (L4).
 */
export function parseEntry(text: string, ctx: EntryContext): EntryParse | null {
  const t = text.trim();
  if (t === "") return null;

  // "cash check" and similar commands have no amount, so they are not entries.
  if (CASH_WORD.test(t) && !SALE_WORD.test(t) && !PROMISE_WORD.test(t)) {
    const paise = amountPaise(extractDate(t, ctx.now).rest);
    return paise === null ? null : { kind: "proposal", proposal: { kind: "cash.set", paise } };
  }

  if (PROMISE_WORD.test(t)) {
    const date = extractDate(t, ctx.now);
    const hits = matchCustomers(date.rest, ctx.customers);
    if (hits.length === 0 && date.iso === null) return null; // "dene" in an ordinary sentence
    if (hits.length === 0) return { kind: "clarify", reason: "promise_client_none" };
    if (hits.length > 1) return { kind: "clarify", reason: "promise_client_many" };
    if (date.iso === null || date.invalid) return { kind: "clarify", reason: "promise_date" };
    return { kind: "proposal", proposal: { kind: "promise.record", customerId: hits[0].id, customerName: hits[0].name, promisedOn: date.iso } };
  }

  if (PAYABLE_WORD.test(t) && !SALE_WORD.test(t)) {
    const date = extractDate(t, ctx.now);
    const paise = amountPaise(date.rest);
    if (paise === null) return null; // "bill dikhao" has no amount, so it is not an entry
    if (date.iso === null || date.invalid) return { kind: "clarify", reason: "payable_date" };
    const p = proposeCommitment({ label: labelOf(date.rest), amountPaise: paise, dueDate: date.iso });
    if (p.kind === "clarify") {
      const reason: ClarifyReason = p.reason === "label" ? "payable_label" : p.reason === "amount" ? "payable_amount" : "payable_date";
      return { kind: "clarify", reason };
    }
    return { kind: "proposal", proposal: { kind: "payable.add", label: p.draft.label, amountPaise: p.draft.amountPaise, dueDate: p.draft.dueDate } };
  }

  return null;
}

/** The read-back shown in the sheet and spoken aloud. Amounts are read in digits; nothing is written until haan. */
export function proposalCard(p: EntryProposal): { head: string; points: string[] } {
  if (p.kind === "cash.set") {
    return {
      head: `Cash ${formatINR(p.paise)} rakhein?`,
      points: ["Cash on hand update hoga.", "Khata (ledger) nahi badlega."],
    };
  }
  if (p.kind === "payable.add") {
    return {
      head: `${p.label} ${formatINR(p.amountPaise)}, ${p.dueDate} tak, radar mein jodein?`,
      points: ["Cash-Shortage Radar mein add hoga.", "Khata (ledger) nahi badlega."],
    };
  }
  return {
    head: `${p.customerName} ${p.promisedOn} tak denge?`,
    points: ["Vaada Cash-Shortage Radar mein jud jaayega."],
  };
}

/** The sheet card for a waiting proposal, with the haan and nahi buttons. */
export function entryCardHtml(p: EntryProposal): string {
  const { head, points } = proposalCard(p);
  const list = points.length > 0 ? `<ul class="reply-points">${points.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
  return `<div class="reply-card entry-card"><p class="reply-head">${esc(head)}</p>${list}`
    + `<div class="pair"><button type="button" class="btn-confirm yes" data-act="entry-yes">haan</button>`
    + `<button type="button" class="btn-confirm no" data-act="entry-no">nahi</button></div></div>`;
}

/** What the agent says when an entry is missing something. Asks for the one missing part (L4). */
export function clarifyText(reason: ClarifyReason): string {
  switch (reason) {
    case "payable_amount": return "Kitne ka bill hai? Jaise: 12000.";
    case "payable_label": return "Kis cheez ka bill hai?";
    case "payable_date": return "Kab tak dena hai? Jaise: 20 tarikh tak.";
    case "promise_client_none": return "Is naam ka client nahi mila. Poora naam boliye.";
    case "promise_client_many": return "Ek se zyada client mile. Poora naam boliye.";
    case "promise_date": return "Kis tarikh tak denge? Jaise: 20 tarikh ko.";
  }
}

const NO_WORDS = new Set(["nahi", "nahin", "no", "cancel", "rehne do", "रद्द", "नहीं"]);
/** A waiting proposal is dropped on nahi, cancel or rehne do. */
export function isNo(text: string): boolean {
  return NO_WORDS.has(text.trim().toLowerCase());
}
