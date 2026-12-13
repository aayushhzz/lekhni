// Universal Financial Inbox: ingests Email (subject/body/attachments) & WhatsApp messages,
// classifies each item (GST purchase bill, sales invoice, bank/UPI credit/debit, or ignore),
// extracts structured integer-paise fields, and runs autonomous reconciliation.
import { formatINR } from "../domain/money";
import type { Customer, Lang } from "../engine/types";
import type { LedgerState } from "../ledger/types";
import type { Commitment } from "../problems/commitments";
import { buildPurchaseBill, isValidGstin, type PurchaseBill } from "../purchases/purchases";
import {
  parseBankCsv,
  parseUpiText,
  reconcileTransactions,
  type ReconciledItem,
} from "../reconcile/reconcile";

export type InboxChannel = "email" | "whatsapp";
export type InboxCategory =
  | "gst_purchase_bill"
  | "sales_invoice"
  | "bank_upi_credit"
  | "bank_upi_debit"
  | "ignore";

export interface RawInboxMessage {
  id: string;
  channel: InboxChannel;
  sender: string;
  subject?: string;
  body: string;
  receivedAt: string; // ISO-8601
  attachments?: { filename: string; content: string }[];
}

export interface InboxItem {
  id: string;
  channel: InboxChannel;
  sender: string;
  subject: string;
  receivedAt: string;
  category: InboxCategory;
  summary: string;
  amountPaise: number;
  taxPaise: number;
  gstin: string | null;
  invoiceNumber: string | null;
  utr: string | null;
  reconciled: ReconciledItem | null;
  draftPurchase: PurchaseBill | null;
  status: "auto_matched" | "needs_review" | "posted" | "ignored";
}

export interface InboxBatchSummary {
  items: InboxItem[];
  newCount: number;
  autoMatchedCount: number;
  needsReviewCount: number;
  purchaseBillsCount: number;
  itcUnlockedPaise: number;
  blockedItcPaise: number;
  matchedCreditsPaise: number;
}

const GSTIN_FIND_RE = /\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1})\b/i;
const INV_FIND_RE = /\b(?:inv(?:oice)?|bill)\s*(?:no\.?|#|:)?\s*([A-Z0-9/-]{3,20})\b/i;
const AMT_FIND_RE = /(?:total|grand\s*total|amount|rs\.?|inr|₹)\s*[:.]?\s*([\d,]+(?:\.\d{1,2})?)/i;
const GST_RATE_RE = /\b(5|12|18|28)\s*%\s*(?:gst|igst|cgst)?\b/i;

function toPaise(raw: string): number {
  const n = Number(raw.replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
}

/**
 * Classifies and extracts a single raw email or WhatsApp message, then runs autonomous reconciliation.
 */
export function processInboxMessage(
  msg: RawInboxMessage,
  ctx: {
    shopId: string;
    shopStateCode: string | null;
    ledger: LedgerState;
    customers: Customer[];
    openCommitments: Commitment[];
    existingUtrs: Set<string>;
  },
): InboxItem[] {
  const fallbackDate = msg.receivedAt.slice(0, 10);
  const fullText = `${msg.subject ?? ""}\n${msg.body}`;
  const out: InboxItem[] = [];

  // 1. CSV attachments -> Bank/UPI Reconciler
  for (const att of msg.attachments ?? []) {
    if (/\.csv$/i.test(att.filename)) {
      const txns = parseBankCsv(att.content, fallbackDate);
      if (txns.length > 0) {
        const rec = reconcileTransactions({
          txns,
          ledger: ctx.ledger,
          customers: ctx.customers,
          openCommitments: ctx.openCommitments,
          existingUtrs: ctx.existingUtrs,
        });
        for (const r of rec.items) {
          out.push({
            id: `${msg.id}-${r.txn.id}`,
            channel: msg.channel,
            sender: msg.sender,
            subject: `${msg.subject ?? att.filename}`,
            receivedAt: msg.receivedAt,
            category: r.txn.direction === "credit" ? "bank_upi_credit" : "bank_upi_debit",
            summary: r.reason,
            amountPaise: r.txn.amountPaise,
            taxPaise: 0,
            gstin: null,
            invoiceNumber: null,
            utr: r.txn.utr,
            reconciled: r,
            draftPurchase: null,
            status: r.status === "exact_match" ? "auto_matched" : r.status === "duplicate" ? "ignored" : "needs_review",
          });
        }
        return out;
      }
    }
  }

  // 2. Bank / UPI alert text
  const isBankAlert = /\b(credited|debited|upi|utr|rrn|neft|imps|a\/c)\b/i.test(fullText)
    && !/\b(tax\s*invoice|gstin|hsn|bill\s*of\s*supply)\b/i.test(fullText);
  if (isBankAlert) {
    const txns = parseUpiText(fullText, fallbackDate);
    if (txns.length > 0) {
      const rec = reconcileTransactions({
        txns,
        ledger: ctx.ledger,
        customers: ctx.customers,
        openCommitments: ctx.openCommitments,
        existingUtrs: ctx.existingUtrs,
      });
      for (const r of rec.items) {
        out.push({
          id: `${msg.id}-${r.txn.id}`,
          channel: msg.channel,
          sender: msg.sender,
          subject: msg.subject ?? "Bank / UPI Alert",
          receivedAt: msg.receivedAt,
          category: r.txn.direction === "credit" ? "bank_upi_credit" : "bank_upi_debit",
          summary: r.reason,
          amountPaise: r.txn.amountPaise,
          taxPaise: 0,
          gstin: null,
          invoiceNumber: null,
          utr: r.txn.utr,
          reconciled: r,
          draftPurchase: null,
          status: r.status === "exact_match" ? "auto_matched" : r.status === "duplicate" ? "ignored" : "needs_review",
        });
      }
      return out;
    }
  }

  // 3. GST Bill / Supplier Invoice detection
  const isBill = /\b(tax\s*invoice|gst\s*bill|gstin|hsn|purchase\s*bill|invoice|bill)\b/i.test(fullText);
  const amtMatch = AMT_FIND_RE.exec(fullText);
  const totalPaise = amtMatch ? toPaise(amtMatch[1]) : 0;

  if (isBill && totalPaise > 0) {
    const gstinMatch = GSTIN_FIND_RE.exec(fullText);
    const gstin = gstinMatch ? gstinMatch[1].toUpperCase() : null;
    const invMatch = INV_FIND_RE.exec(fullText);
    const invoiceNumber = invMatch ? invMatch[1].toUpperCase() : `INB-${msg.id.slice(0, 6)}`;
    const rateMatch = GST_RATE_RE.exec(fullText);
    const gstRate = rateMatch ? Number(rateMatch[1]) : 18;
    const taxablePaise = Math.round((totalPaise * 100) / (100 + gstRate));

    const supplierName = msg.sender.replace(/<[^>]+>/g, "").trim() || "Supplier";
    const draftPurchase = buildPurchaseBill({
      id: `pur-${msg.id}`,
      shopId: ctx.shopId,
      supplierName,
      supplierGstin: gstin,
      invoiceNumber,
      invoiceDate: fallbackDate,
      category: "stock",
      shopStateCode: ctx.shopStateCode,
      lines: [{ itemName: msg.subject ?? "Invoiced Stock", taxablePaise, taxRatePercent: gstRate }],
      createdAt: msg.receivedAt,
      note: `Imported from ${msg.channel}`,
    });

    const isGstBill = isValidGstin(gstin);
    return [{
      id: msg.id,
      channel: msg.channel,
      sender: supplierName,
      subject: msg.subject ?? `Invoice ${invoiceNumber}`,
      receivedAt: msg.receivedAt,
      category: isGstBill ? "gst_purchase_bill" : "sales_invoice",
      summary: isGstBill
        ? `GST Purchase Bill ${invoiceNumber} (${formatINR(draftPurchase.totalPaise, { alwaysPaise: true })}, ITC ${formatINR(draftPurchase.totalTaxPaise, { alwaysPaise: true })})`
        : `Invoice ${invoiceNumber} (${formatINR(draftPurchase.totalPaise, { alwaysPaise: true })}) — missing GSTIN`,
      amountPaise: draftPurchase.totalPaise,
      taxPaise: draftPurchase.totalTaxPaise,
      gstin,
      invoiceNumber,
      utr: null,
      reconciled: null,
      draftPurchase,
      status: isGstBill ? "auto_matched" : "needs_review",
    }];
  }

  // 4. Non-financial / noise
  return [{
    id: msg.id,
    channel: msg.channel,
    sender: msg.sender,
    subject: msg.subject ?? "(No subject)",
    receivedAt: msg.receivedAt,
    category: "ignore",
    summary: "Non-financial message (ignored)",
    amountPaise: 0,
    taxPaise: 0,
    gstin: null,
    invoiceNumber: null,
    utr: null,
    reconciled: null,
    draftPurchase: null,
    status: "ignored",
  }];
}

export function summarizeInboxBatch(items: InboxItem[]): InboxBatchSummary {
  let autoMatchedCount = 0;
  let needsReviewCount = 0;
  let purchaseBillsCount = 0;
  let itcUnlockedPaise = 0;
  let blockedItcPaise = 0;
  let matchedCreditsPaise = 0;

  for (const it of items) {
    if (it.status === "auto_matched") autoMatchedCount++;
    else if (it.status === "needs_review") needsReviewCount++;

    if (it.draftPurchase) {
      purchaseBillsCount++;
      if (it.draftPurchase.itcEligible) itcUnlockedPaise += it.draftPurchase.totalTaxPaise;
      else blockedItcPaise += it.draftPurchase.totalTaxPaise;
    }
    if (it.category === "bank_upi_credit" && it.status === "auto_matched") {
      matchedCreditsPaise += it.amountPaise;
    }
  }

  return {
    items,
    newCount: items.filter((i) => i.status !== "ignored").length,
    autoMatchedCount,
    needsReviewCount,
    purchaseBillsCount,
    itcUnlockedPaise,
    blockedItcPaise,
    matchedCreditsPaise,
  };
}

export function speakableInboxBrief(summary: InboxBatchSummary, lang: Lang): string {
  const money = (p: number) => formatINR(p, { alwaysPaise: true });
  if (summary.newCount === 0) {
    return lang === "hi" ? "इनबॉक्स में कोई नया बिल या पेमेंट नहीं आया है।" : "No new financial items in your inbox yet.";
  }
  if (lang === "hinglish" || lang === "hi") {
    return `Inbox mein ${summary.newCount} naye financial items aaye hain. ${summary.autoMatchedCount} auto-match ho gaye, ${summary.purchaseBillsCount} GST/purchase bills mein ${money(summary.itcUnlockedPaise)} ITC ready hai, aur ${money(summary.matchedCreditsPaise)} UPI payments match hue. ${summary.needsReviewCount} items review ke liye baaki hain.`;
  }
  return `Your financial inbox processed ${summary.newCount} items: ${summary.autoMatchedCount} auto-matched, ${summary.purchaseBillsCount} invoice/GST bills (${money(summary.itcUnlockedPaise)} ITC eligible), and ${money(summary.matchedCreditsPaise)} in matched UPI credits. ${summary.needsReviewCount} item(s) need your review.`;
}
