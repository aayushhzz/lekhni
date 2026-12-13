// Customer Party Statement Document + PDF generator (dispute-proof date-range ledger).
// Pure builder + pdf-lib renderer (matches src/pdf/billPdf.ts).
import "regenerator-runtime/runtime.js";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { formatINR } from "../domain/money";
import { computeCustomerAging, type AgingBuckets } from "../ledger/creditLimit";
import type { LedgerState, StoredEntry } from "../ledger/types";
import type { ShopProfile } from "../billing/bill";

export interface StatementRow {
  date: string;       // YYYY-MM-DD
  ref: string;        // bill number or entry type
  description: string;
  debitPaise: number;  // credit_sale (increases udhaar)
  creditPaise: number; // payment (reduces udhaar)
  balancePaise: number;
}

export interface StatementDocument {
  shop: Pick<ShopProfile, "name" | "address" | "phone" | "gstin" | "upiId">;
  customerName: string;
  customerPhone: string | null;
  fromDate: string;
  toDate: string;
  openingBalancePaise: number;
  rows: StatementRow[];
  closingBalancePaise: number;
  aging: AgingBuckets;
  creditLimitPaise: number | null;
}

function entryDelta(e: StoredEntry, entriesById: Map<string, StoredEntry>): number {
  if (e.kind === "credit_sale") return e.amountPaise;
  if (e.kind === "payment") return e.amountPaise; // payment entries are negative paise in Lekhni's ledger
  if (e.kind === "reversal" && e.reversesEntryId) {
    const orig = entriesById.get(e.reversesEntryId);
    if (!orig) return 0;
    if (orig.kind === "credit_sale" || orig.kind === "payment") return -orig.amountPaise;
  }
  return 0;
}

export function buildStatementDocument(opts: {
  shop: Pick<ShopProfile, "name" | "address" | "phone" | "gstin" | "upiId">;
  ledger: LedgerState;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  fromDate: string;
  toDate: string;
  nowIso: string;
  creditLimitPaise?: number | null;
}): StatementDocument {
  const entriesById = new Map(opts.ledger.entries.map((e) => [e.id, e]));
  const billsById = new Map(opts.ledger.bills.map((b) => [b.id, b]));
  const custEntries = opts.ledger.entries
    .filter((e) => e.customerId === opts.customerId && e.kind !== "cash_sale")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  let openingBalancePaise = 0;
  let running = 0;
  const rows: StatementRow[] = [];

  for (const e of custEntries) {
    const day = e.createdAt.slice(0, 10);
    const delta = entryDelta(e, entriesById);
    if (delta === 0) continue;
    if (day < opts.fromDate) {
      openingBalancePaise += delta;
      running += delta;
      continue;
    }
    if (day > opts.toDate) continue;

    running += delta;
    const bill = e.billId ? billsById.get(e.billId) : null;
    const ref = bill ? bill.number : e.kind === "payment" ? "PAYMENT" : e.kind === "reversal" ? "REVERSAL" : "UDHAAR";
    const description =
      e.kind === "credit_sale" ? (bill ? `Credit Bill ${bill.number}` : e.note || "Credit sale")
      : e.kind === "payment" ? (e.note || "Payment received")
      : (e.note || "Reversal entry");

    rows.push({
      date: day,
      ref,
      description,
      debitPaise: delta > 0 ? delta : 0,
      creditPaise: delta < 0 ? -delta : 0,
      balancePaise: running,
    });
  }

  return {
    shop: opts.shop,
    customerName: opts.customerName,
    customerPhone: opts.customerPhone,
    fromDate: opts.fromDate,
    toDate: opts.toDate,
    openingBalancePaise,
    rows,
    closingBalancePaise: running,
    aging: computeCustomerAging(opts.ledger, opts.customerId, opts.nowIso),
    creditLimitPaise: opts.creditLimitPaise ?? null,
  };
}

export function renderStatementText(doc: StatementDocument): string {
  const money = (p: number) => formatINR(p, { alwaysPaise: true });
  const lines: string[] = [
    `*${doc.shop.name}* — Party Statement`,
    `Customer: ${doc.customerName}${doc.customerPhone ? ` (${doc.customerPhone})` : ""}`,
    `Period: ${doc.fromDate} to ${doc.toDate}`,
    `Opening Balance: ${money(doc.openingBalancePaise)}`,
    "",
  ];
  for (const r of doc.rows) {
    const kind = r.debitPaise > 0 ? `+${money(r.debitPaise)}` : `-${money(r.creditPaise)}`;
    lines.push(`${r.date} | ${r.ref} | ${kind} | Bal: ${money(r.balancePaise)}`);
  }
  lines.push("");
  lines.push(`*Closing Balance Due: ${money(doc.closingBalancePaise)}*`);
  if (doc.aging.days31to60 + doc.aging.days61to90 + doc.aging.days90Plus > 0) {
    lines.push(
      `Aging: 0-30d ${money(doc.aging.current0to30)} | 31-60d ${money(doc.aging.days31to60)} | 61-90d ${money(doc.aging.days61to90)} | 90+d ${money(doc.aging.days90Plus)}`,
    );
  }
  if (doc.shop.upiId && doc.closingBalancePaise > 0) {
    lines.push(`Pay via UPI: ${doc.shop.upiId}`);
  }
  return lines.join("\n");
}

export async function renderStatementPdf(doc: StatementDocument, fontBytes: Uint8Array): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`Statement - ${doc.customerName}`);
  pdf.setCreator("Lekhni");
  const font = await pdf.embedFont(fontBytes, { subset: true });

  const PAGE_W = 595;
  const PAGE_H = 842;
  const MARGIN = 40;
  const LINE = 14;
  const money = (p: number) => formatINR(p, { alwaysPaise: true });
  const ink = rgb(0.1, 0.1, 0.1);
  const muted = rgb(0.4, 0.4, 0.4);

  let page: PDFPage = pdf.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;

  const ensureSpace = (need = 24) => {
    if (y - need < MARGIN) {
      page = pdf.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MARGIN;
    }
  };
  const text = (s: string, x: number, size = 10, color = ink, curY = y) => {
    page.drawText(s, { x, y: curY, size, font, color });
  };
  const rightText = (s: string, xRight: number, size = 10, color = ink, curY = y) => {
    const w = font.widthOfTextAtSize(s, size);
    page.drawText(s, { x: xRight - w, y: curY, size, font, color });
  };

  text(doc.shop.name, MARGIN, 15, ink);
  y -= 16;
  if (doc.shop.address) { text(doc.shop.address, MARGIN, 9, muted); y -= 12; }
  if (doc.shop.gstin) { text(`GSTIN: ${doc.shop.gstin}`, MARGIN, 9, muted); y -= 12; }
  y -= 6;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_W - MARGIN, y }, thickness: 0.6, color: muted });
  y -= 18;

  text("PARTY LEDGER STATEMENT", MARGIN, 12, ink);
  rightText(`${doc.fromDate} to ${doc.toDate}`, PAGE_W - MARGIN, 10, muted);
  y -= 16;
  text(`Party: ${doc.customerName}`, MARGIN, 10, ink);
  if (doc.customerPhone) rightText(`Phone: ${doc.customerPhone}`, PAGE_W - MARGIN, 9, muted);
  y -= 16;
  text("Opening Balance:", MARGIN, 10, muted);
  rightText(money(doc.openingBalancePaise), PAGE_W - MARGIN, 10, ink);
  y -= 18;

  // Header
  text("Date", MARGIN, 9, muted);
  text("Ref", MARGIN + 70, 9, muted);
  text("Details", MARGIN + 150, 9, muted);
  rightText("Debit (+)", PAGE_W - MARGIN - 160, 9, muted);
  rightText("Credit (-)", PAGE_W - MARGIN - 80, 9, muted);
  rightText("Balance", PAGE_W - MARGIN, 9, muted);
  y -= 6;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_W - MARGIN, y }, thickness: 0.4, color: muted });
  y -= 14;

  for (const r of doc.rows) {
    ensureSpace(20);
    text(r.date, MARGIN, 9, ink);
    text(r.ref.slice(0, 14), MARGIN + 70, 9, ink);
    text(r.description.slice(0, 28), MARGIN + 150, 9, ink);
    if (r.debitPaise > 0) rightText(money(r.debitPaise), PAGE_W - MARGIN - 160, 9, ink);
    if (r.creditPaise > 0) rightText(money(r.creditPaise), PAGE_W - MARGIN - 80, 9, ink);
    rightText(money(r.balancePaise), PAGE_W - MARGIN, 9, ink);
    y -= LINE;
  }

  ensureSpace(60);
  y -= 6;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_W - MARGIN, y }, thickness: 0.6, color: ink });
  y -= 16;
  text("Closing Balance Due", MARGIN, 11, ink);
  rightText(money(doc.closingBalancePaise), PAGE_W - MARGIN, 11, ink);
  y -= 18;
  text(
    `Aging — 0-30d: ${money(doc.aging.current0to30)} | 31-60d: ${money(doc.aging.days31to60)} | 61-90d: ${money(doc.aging.days61to90)} | 90+d: ${money(doc.aging.days90Plus)}`,
    MARGIN,
    8.5,
    muted,
  );
  if (doc.shop.upiId && doc.closingBalancePaise > 0) {
    y -= 14;
    text(`Pay via UPI: ${doc.shop.upiId}`, MARGIN, 9, ink);
  }

  return pdf.save();
}
