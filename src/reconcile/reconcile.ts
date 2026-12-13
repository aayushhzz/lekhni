// Pure Bank CSV & UPI/SMS Statement Auto-Reconciliation Engine.
// Integer paise everywhere; no Date.now(), no fetch.
import { formatINR } from "../domain/money";
import type { Customer, Lang } from "../engine/types";
import { balance } from "../ledger/ledger";
import type { LedgerState } from "../ledger/types";
import type { Commitment } from "../problems/commitments";

export type TxnDirection = "credit" | "debit";

export interface ParsedBankTxn {
  id: string;
  date: string; // YYYY-MM-DD
  direction: TxnDirection;
  amountPaise: number;
  utr: string | null;
  upiHandle: string | null;
  partyHint: string | null;
  narration: string;
}

export type MatchStatus = "exact_match" | "needs_review" | "unmatched" | "duplicate";

export interface ReconciledItem {
  txn: ParsedBankTxn;
  status: MatchStatus;
  matchedCustomerId: string | null;
  matchedCustomerName: string | null;
  matchedCommitmentId: string | null;
  matchedCommitmentLabel: string | null;
  reason: string;
  confirmed: boolean;
}

export interface ReconciliationSummary {
  items: ReconciledItem[];
  totalCreditsPaise: number;
  totalDebitsPaise: number;
  exactCount: number;
  reviewCount: number;
  unmatchedCount: number;
  duplicateCount: number;
  unmatchedCreditsPaise: number;
  unmatchedDebitsPaise: number;
  risks: string[];
}

function parseAmountToPaise(raw: string): number {
  const cleaned = raw.replace(/[₹,\s]/g, "").replace(/^(rs\.?|inr)/i, "");
  if (!cleaned) return 0;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100);
}

function normalizeDate(raw: string, fallbackDate: string): string {
  const s = raw.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) return s;
  const dmy4 = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmy4) {
    return `${dmy4[3]}-${dmy4[2].padStart(2, "0")}-${dmy4[1].padStart(2, "0")}`;
  }
  const dmy2 = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2})$/.exec(s);
  if (dmy2) {
    return `20${dmy2[3]}-${dmy2[2].padStart(2, "0")}-${dmy2[1].padStart(2, "0")}`;
  }
  return fallbackDate;
}

function extractUpiMeta(narration: string): {
  utr: string | null;
  upiHandle: string | null;
  partyHint: string | null;
} {
  const upiHandleMatch = /([a-zA-Z0-9._-]+@[a-zA-Z0-9]+)/.exec(narration);
  const upiHandle = upiHandleMatch ? upiHandleMatch[1].toLowerCase() : null;

  // 12-digit UPI RRN/UTR or explicit Ref/UTR token
  const refMatch = /(?:utr|rrn|ref(?:\s*no)?|upi)[/:.\s#-]*([a-zA-Z0-9]{8,22})/i.exec(narration)
    ?? /\b(\d{12})\b/.exec(narration);
  const utr = refMatch ? refMatch[1].toUpperCase() : null;

  // Common Indian bank UPI narration: UPI/432198765432/RAMESH BUILDERS/ramesh@okaxis
  let partyHint: string | null = null;
  const slashParts = narration.split("/").map((p) => p.trim()).filter(Boolean);
  if (slashParts.length >= 3 && /^upi$/i.test(slashParts[0])) {
    const candidate = slashParts.find((p, idx) => idx >= 2 && !/^\d+$/.test(p) && !p.includes("@") && p.length >= 3);
    if (candidate) partyHint = candidate;
  }
  if (!partyHint) {
    const fromTo = /\b(?:from|to|by)\s+([A-Za-z][A-Za-z\s]{2,30}?)(?:\s+(?:on|via|ref|utr|upi|a\/c|$))/i.exec(narration);
    if (fromTo) partyHint = fromTo[1].trim();
  }
  if (!partyHint && upiHandle) {
    partyHint = upiHandle.split("@")[0].replace(/[._-]+/g, " ").trim();
  }

  return { utr, upiHandle, partyHint };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Parses standard Indian bank statement CSVs (HDFC, SBI, ICICI, Axis, Kotak, or generic).
 */
export function parseBankCsv(csvText: string, fallbackDate: string): ParsedBankTxn[] {
  const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const idxDate = headers.findIndex((h) => /date/.test(h));
  const idxNarr = headers.findIndex((h) => /(narration|particular|description|remark|detail)/.test(h));
  const idxRef = headers.findIndex((h) => /(utr|ref|chq|txn\s*id)/.test(h));
  const idxCredit = headers.findIndex((h) => /(credit|deposit|cr\b)/.test(h));
  const idxDebit = headers.findIndex((h) => /(debit|withdrawal|dr\b)/.test(h));
  const idxAmt = headers.findIndex((h) => /^amount/.test(h));
  const idxType = headers.findIndex((h) => /^(type|cr\/dr|dr\/cr)/.test(h));

  const txns: ParsedBankTxn[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length < 2) continue;

    const narration = idxNarr >= 0 ? (cols[idxNarr] ?? "") : cols.join(" ");
    const date = normalizeDate(idxDate >= 0 ? (cols[idxDate] ?? "") : "", fallbackDate);

    let direction: TxnDirection = "credit";
    let amountPaise = 0;

    if (idxCredit >= 0 || idxDebit >= 0) {
      const cr = idxCredit >= 0 ? parseAmountToPaise(cols[idxCredit] ?? "") : 0;
      const dr = idxDebit >= 0 ? parseAmountToPaise(cols[idxDebit] ?? "") : 0;
      if (cr > 0) {
        direction = "credit";
        amountPaise = cr;
      } else if (dr > 0) {
        direction = "debit";
        amountPaise = dr;
      }
    } else if (idxAmt >= 0) {
      amountPaise = parseAmountToPaise(cols[idxAmt] ?? "");
      const t = idxType >= 0 ? (cols[idxType] ?? "").toLowerCase() : "";
      direction = /\b(dr|debit|withdr)/.test(t) ? "debit" : "credit";
    }

    if (amountPaise <= 0) continue;
    const meta = extractUpiMeta(narration);
    const colRef = idxRef >= 0 ? (cols[idxRef] ?? "").trim().toUpperCase() : "";
    const utr = colRef || meta.utr;

    txns.push({
      id: `csv-${i}-${utr ?? amountPaise}`,
      date,
      direction,
      amountPaise,
      utr,
      upiHandle: meta.upiHandle,
      partyHint: meta.partyHint,
      narration,
    });
  }
  return txns;
}

/**
 * Parses pasted bank/UPI SMS or notification lines (one transaction per line).
 */
export function parseUpiText(rawText: string, fallbackDate: string): ParsedBankTxn[] {
  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const txns: ParsedBankTxn[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const amtMatch = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i.exec(line);
    if (!amtMatch) continue;
    const amountPaise = parseAmountToPaise(amtMatch[1]);
    if (amountPaise <= 0) continue;

    const isDebit = /\b(debited|paid|sent|withdrawn|dr)\b/i.test(line) && !/\b(credited|received)\b/i.test(line);
    const direction: TxnDirection = isDebit ? "debit" : "credit";
    const dateMatch = /\b(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2})\b/.exec(line);
    const date = dateMatch ? normalizeDate(dateMatch[1], fallbackDate) : fallbackDate;
    const meta = extractUpiMeta(line);

    txns.push({
      id: `sms-${i}-${meta.utr ?? amountPaise}`,
      date,
      direction,
      amountPaise,
      utr: meta.utr,
      upiHandle: meta.upiHandle,
      partyHint: meta.partyHint,
      narration: line,
    });
  }
  return txns;
}

function matchCustomer(
  txn: ParsedBankTxn,
  customers: Customer[],
): Customer[] {
  const haystack = `${txn.narration} ${txn.partyHint ?? ""} ${txn.upiHandle ?? ""}`.toLowerCase();
  const hits: Customer[] = [];
  for (const c of customers) {
    const names = [c.name, ...(c.aliases ?? [])]
      .map((n) => n.trim().toLowerCase())
      .filter((n) => n.length >= 3);
    if (names.some((n) => haystack.includes(n))) {
      hits.push(c);
      continue;
    }
    // Check first significant token (e.g., "Ramesh" in "Ramesh Builders") if >= 4 chars
    const first = c.name.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
    if (first.length >= 4 && haystack.includes(first)) {
      hits.push(c);
    }
  }
  return hits;
}

/**
 * Auto-matches parsed bank/UPI transactions against the shop's customers, balances, and open payables.
 */
export function reconcileTransactions(opts: {
  txns: ParsedBankTxn[];
  ledger: LedgerState;
  customers: Customer[];
  openCommitments: Commitment[];
  existingUtrs: Set<string>;
}): ReconciliationSummary {
  const { txns, ledger, customers, openCommitments, existingUtrs } = opts;
  const seenUtrs = new Set(existingUtrs);
  const items: ReconciledItem[] = [];

  let totalCreditsPaise = 0;
  let totalDebitsPaise = 0;
  let exactCount = 0;
  let reviewCount = 0;
  let unmatchedCount = 0;
  let duplicateCount = 0;
  let unmatchedCreditsPaise = 0;
  let unmatchedDebitsPaise = 0;

  for (const txn of txns) {
    if (txn.direction === "credit") totalCreditsPaise += txn.amountPaise;
    else totalDebitsPaise += txn.amountPaise;

    if (txn.utr && seenUtrs.has(txn.utr)) {
      duplicateCount++;
      items.push({
        txn,
        status: "duplicate",
        matchedCustomerId: null,
        matchedCustomerName: null,
        matchedCommitmentId: null,
        matchedCommitmentLabel: null,
        reason: `UTR ${txn.utr} already imported`,
        confirmed: false,
      });
      continue;
    }
    if (txn.utr) seenUtrs.add(txn.utr);

    if (txn.direction === "credit") {
      const hits = matchCustomer(txn, customers);
      if (hits.length === 1) {
        const cust = hits[0];
        const due = balance(ledger, cust.id);
        if (due > 0) {
          exactCount++;
          items.push({
            txn,
            status: "exact_match",
            matchedCustomerId: cust.id,
            matchedCustomerName: cust.name,
            matchedCommitmentId: null,
            matchedCommitmentLabel: null,
            reason: due === txn.amountPaise
              ? `Exact balance match for ${cust.name}`
              : `Matched ${cust.name} (udhaar ${formatINR(due, { alwaysPaise: true })})`,
            confirmed: false,
          });
        } else {
          reviewCount++;
          items.push({
            txn,
            status: "needs_review",
            matchedCustomerId: cust.id,
            matchedCustomerName: cust.name,
            matchedCommitmentId: null,
            matchedCommitmentLabel: null,
            reason: `${cust.name} matched, but current udhaar is ₹0 (advance?)`,
            confirmed: false,
          });
        }
      } else if (hits.length > 1) {
        reviewCount++;
        items.push({
          txn,
          status: "needs_review",
          matchedCustomerId: hits[0].id,
          matchedCustomerName: hits[0].name,
          matchedCommitmentId: null,
          matchedCommitmentLabel: null,
          reason: `Ambiguous: matches ${hits.map((h) => h.name).join(", ")}`,
          confirmed: false,
        });
      } else {
        unmatchedCount++;
        unmatchedCreditsPaise += txn.amountPaise;
        items.push({
          txn,
          status: "unmatched",
          matchedCustomerId: null,
          matchedCustomerName: null,
          matchedCommitmentId: null,
          matchedCommitmentLabel: null,
          reason: "No matching customer in khata (walk-in or new party)",
          confirmed: false,
        });
      }
    } else {
      // Debit: match against open payables/commitments
      const hay = `${txn.narration} ${txn.partyHint ?? ""}`.toLowerCase();
      const hit = openCommitments.find((c) => {
        const words = c.label.toLowerCase().split(/\s+/).filter((w) => w.length >= 4);
        return words.some((w) => hay.includes(w)) || c.amountPaise === txn.amountPaise;
      });
      if (hit) {
        exactCount++;
        items.push({
          txn,
          status: "exact_match",
          matchedCustomerId: null,
          matchedCustomerName: null,
          matchedCommitmentId: hit.id,
          matchedCommitmentLabel: hit.label,
          reason: `Matches payable: ${hit.label}`,
          confirmed: false,
        });
      } else {
        unmatchedCount++;
        unmatchedDebitsPaise += txn.amountPaise;
        items.push({
          txn,
          status: "unmatched",
          matchedCustomerId: null,
          matchedCustomerName: null,
          matchedCommitmentId: null,
          matchedCommitmentLabel: null,
          reason: "Unmatched debit — record as purchase/expense to avoid missing GST ITC",
          confirmed: false,
        });
      }
    }
  }

  const risks: string[] = [];
  const money = (p: number) => formatINR(p, { alwaysPaise: true });
  if (unmatchedCreditsPaise > 0) {
    risks.push(`${money(unmatchedCreditsPaise)} in unmatched UPI/bank credits — risk of forgetting who paid or double-billing.`);
  }
  if (unmatchedDebitsPaise > 0) {
    risks.push(`${money(unmatchedDebitsPaise)} in unmatched bank debits — if these are business expenses, missing purchase bills means losing GST ITC.`);
  }
  if (reviewCount > 0) {
    risks.push(`${reviewCount} transaction(s) need review (ambiguous party or ₹0 udhaar balance).`);
  }
  if (duplicateCount > 0) {
    risks.push(`${duplicateCount} duplicate UTR(s) were automatically skipped.`);
  }

  return {
    items,
    totalCreditsPaise,
    totalDebitsPaise,
    exactCount,
    reviewCount,
    unmatchedCount,
    duplicateCount,
    unmatchedCreditsPaise,
    unmatchedDebitsPaise,
    risks,
  };
}

/**
 * Generates a natural spoken summary of reconciliation updates and risks for TTS / voice readout.
 */
export function speakableReconciliationBrief(summary: ReconciliationSummary, lang: Lang): string {
  const money = (p: number) => formatINR(p, { alwaysPaise: true });
  if (summary.items.length === 0) {
    return lang === "hi"
      ? "अभी कोई बैंक या UPI एंट्री इम्पोर्ट नहीं हुई है।"
      : "No bank or UPI entries have been imported yet.";
  }
  if (lang === "hinglish" || lang === "hi") {
    const riskPart = summary.risks.length > 0
      ? ` Risk alert: ${summary.risks[0]}`
      : " Koi bada risk nahi mila.";
    return `Bank aur UPI statement mein ${summary.items.length} entries check ki gayi. ${summary.exactCount} seedhe match ho gayi, ${summary.reviewCount} review ke liye hain, aur ${summary.unmatchedCount} unmatched hain. Total credit ${money(summary.totalCreditsPaise)} aur debit ${money(summary.totalDebitsPaise)}.${riskPart}`;
  }
  const riskPart = summary.risks.length > 0
    ? ` Key risk: ${summary.risks[0]}`
    : " No major reconciliation risks detected.";
  return `Reconciled ${summary.items.length} bank and UPI entries: ${summary.exactCount} exact matches, ${summary.reviewCount} need review, and ${summary.unmatchedCount} unmatched. Total credits ${money(summary.totalCreditsPaise)}, debits ${money(summary.totalDebitsPaise)}.${riskPart}`;
}
