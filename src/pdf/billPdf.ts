// K07 §3–4. Bill PDF on the device. Every number comes from the BillDocument (buildBillDocument);
// this file only lays text out. No network call, no storage.
// The font is passed in as bytes so the caller decides when it loads (K08: PDF code loads only when used).

// fontkit's Indic shaper (needed for Devanagari) reads a global regeneratorRuntime that modern
// runtimes lack. This import must come before fontkit; ESM runs imports in order.
import "regenerator-runtime/runtime.js";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { formatINR } from "../domain/money";
import type { BillDocument } from "../billing/bill";

const PAGE_W = 595; // A4 in points
const PAGE_H = 842;
const MARGIN = 40;
const BODY = 10;
const LINE = 14;

interface CmapFont {
  hasGlyphForCodePoint(cp: number): boolean;
}

/** Code points in `text` the font has no glyph for. Empty means every character will print. */
export function uncoveredCharacters(font: CmapFont, text: string): string[] {
  const missing = new Set<string>();
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp > 0x20 && !font.hasGlyphForCodePoint(cp)) missing.add(ch);
  }
  return [...missing];
}

/** All printed text of a bill, in order. Used for the glyph-coverage check and nothing else. */
export function billPrintedText(d: BillDocument): string[] {
  const money = (p: number) => formatINR(p, { alwaysPaise: true });
  const out: string[] = [
    d.shop.name, d.shop.address, d.shop.phone, d.shop.gstin ?? "",
    d.number, d.dateText, d.timeText, d.cancelReason ?? "",
    d.customerName ?? "", d.customerPhone ?? "", d.customerStateCode ?? "",
    d.totalWords, d.shop.upiId ?? "", d.upiLink ?? "", ...d.footer,
  ];
  for (const l of d.lines) {
    out.push(l.itemName, l.qtyText, l.rateText, l.hsn ?? "", money(l.taxablePaise), money(l.linePaise));
    if (l.taxRatePercent !== null) out.push(`${l.taxRatePercent}%`, money(l.taxPaise));
  }
  out.push(money(d.totals.totalPaise));
  return out;
}

/** Greedy word wrap by measured width. A single word wider than the line is split by characters. */
export function wrapText(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let cur = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= maxWidth) {
        cur = next;
        continue;
      }
      if (cur) lines.push(cur);
      cur = "";
      let piece = "";
      for (const ch of word) {
        if (font.widthOfTextAtSize(piece + ch, size) > maxWidth && piece) {
          lines.push(piece);
          piece = ch;
        } else {
          piece += ch;
        }
      }
      cur = piece;
    }
    lines.push(cur);
  }
  return lines;
}

interface Cursor {
  page: PDFPage;
  y: number;
}

/** Renders the bill. Throws if the font cannot print a character, rather than print a wrong or empty glyph. */
export async function renderBillPdf(d: BillDocument, fontBytes: Uint8Array): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`Bill ${d.number}`);
  pdf.setCreator("Lekhni");
  const font = await pdf.embedFont(fontBytes, { subset: true });
  const cmap = fontkit.create(fontBytes) as unknown as CmapFont;

  const missing = billPrintedText(d).flatMap((t) => uncoveredCharacters(cmap, t));
  if (missing.length > 0) {
    throw new RangeError(`font has no glyph for: ${[...new Set(missing)].join(" ")}`);
  }

  const cur: Cursor = { page: pdf.addPage([PAGE_W, PAGE_H]), y: PAGE_H - MARGIN };
  const contentW = PAGE_W - 2 * MARGIN;
  const money = (p: number) => formatINR(p, { alwaysPaise: true });

  const ensure = (h: number) => {
    if (cur.y - h < MARGIN) {
      cur.page = pdf.addPage([PAGE_W, PAGE_H]);
      cur.y = PAGE_H - MARGIN;
    }
  };
  const text = (s: string, x: number, size = BODY, maxW = contentW - x + MARGIN) => {
    for (const ln of wrapText(font, s, size, maxW)) {
      ensure(size + 4);
      cur.page.drawText(ln, { x, y: cur.y - size, size, font, color: rgb(0, 0, 0) });
      cur.y -= size + 4;
    }
  };
  const gap = (h = LINE) => {
    cur.y -= h;
  };
  const rule = () => {
    ensure(6);
    cur.page.drawLine({ start: { x: MARGIN, y: cur.y }, end: { x: PAGE_W - MARGIN, y: cur.y }, thickness: 0.5, color: rgb(0.4, 0.4, 0.4) });
    gap(6);
  };
  // Right-aligned number in a column that ends at `rightX`.
  const cell = (s: string, rightX: number, y: number) => {
    cur.page.drawText(s, { x: rightX - font.widthOfTextAtSize(s, BODY), y, size: BODY, font, color: rgb(0, 0, 0) });
  };

  // Header: shop identity (GSTIN only when the shop has one, K02 §5).
  text(d.shop.name, MARGIN, 16);
  text(d.shop.address, MARGIN);
  text(`Ph: ${d.shop.phone}`, MARGIN);
  if (d.taxColumns && d.shop.gstin) text(`GSTIN: ${d.shop.gstin}`, MARGIN);
  if (d.shop.stateCode) text(`State code: ${d.shop.stateCode}`, MARGIN);
  rule();

  // Bill identity.
  text(`Bill ${d.number}`, MARGIN, 12);
  text(`Date: ${d.dateText}${d.timeText ? `  Time: ${d.timeText}` : ""}`, MARGIN);
  if (d.status === "cancelled") text(`CANCELLED: ${d.cancelReason ?? ""}`, MARGIN, 12);
  text(`Customer: ${d.customerName ?? "-"}`, MARGIN);
  if (d.customerPhone) text(`Phone: ${d.customerPhone}`, MARGIN);
  if (d.customerStateCode) text(`Customer state code: ${d.customerStateCode}`, MARGIN);
  gap(4);

  // Line table. Tax columns are omitted for unregistered and composition shops (K07 §1).
  const right = PAGE_W - MARGIN;
  const cols: Record<"item" | "qty" | "rate" | "taxable" | "taxPct" | "tax" | "total", number> = d.taxColumns
    ? { item: MARGIN + 16, qty: 250, rate: 320, taxable: 390, taxPct: 430, tax: 480, total: right }
    : { item: MARGIN + 16, qty: 300, rate: 380, taxable: 0, taxPct: 0, tax: 0, total: right };
  ensure(LINE * 2);
  const headY = cur.y - BODY;
  cur.page.drawText("#", { x: MARGIN, y: headY, size: BODY, font });
  cur.page.drawText("Item", { x: cols.item, y: headY, size: BODY, font });
  cell("Qty", cols.qty, headY);
  cell("Rate", cols.rate, headY);
  if (d.taxColumns) {
    cell("Taxable", cols.taxable, headY);
    cell("GST %", cols.taxPct, headY);
    cell("Tax", cols.tax, headY);
  }
  cell("Total", cols.total, headY);
  cur.y -= LINE;
  rule();

  d.lines.forEach((l, i) => {
    const itemW = cols.qty - cols.item - 8;
    const nameLines = wrapText(font, l.itemName, BODY, itemW);
    ensure(LINE * (nameLines.length + (l.hsn ? 1 : 0)) + 4);
    const rowY = cur.y - BODY;
    cur.page.drawText(`${i + 1}`, { x: MARGIN, y: rowY, size: BODY, font });
    nameLines.forEach((ln, j) => {
      cur.page.drawText(ln, { x: cols.item, y: rowY - j * LINE, size: BODY, font });
    });
    const lastY = rowY - (nameLines.length - 1) * LINE;
    cell(l.qtyText, cols.qty, rowY);
    cell(l.rateText, cols.rate, rowY);
    if (d.taxColumns) {
      cell(money(l.taxablePaise), cols.taxable, rowY);
      cell(l.taxRatePercent === null ? "not set" : `${l.taxRatePercent}%`, cols.taxPct, rowY);
      cell(l.taxRatePercent === null ? "-" : money(l.taxPaise), cols.tax, rowY);
    }
    cell(money(l.linePaise), cols.total, rowY);
    cur.y = lastY - LINE;
    if (l.hsn) {
      cur.page.drawText(`HSN ${l.hsn}`, { x: cols.item, y: cur.y + 2, size: 8, font });
      cur.y -= LINE - 2;
    }
  });
  rule();

  // Totals. The rounded total is the sum of the line totals, checked in buildBillDocument.
  const totalRow = (label: string, value: string) => {
    ensure(LINE);
    cell(label, cols.total - 90, cur.y - BODY);
    cell(value, cols.total, cur.y - BODY);
    cur.y -= LINE;
  };
  if (d.taxColumns) {
    totalRow("Taxable value", money(d.totals.taxablePaise));
    if (d.intraState) {
      totalRow("CGST", money(d.totals.cgstPaise));
      totalRow("SGST", money(d.totals.sgstPaise));
    } else {
      totalRow("IGST", money(d.totals.igstPaise));
    }
  }
  totalRow("Total", money(d.totals.totalPaise));
  gap(4);
  text(`In words: ${d.totalWords}`, MARGIN);

  // UPI payment request (K07 §4). Printed as a link, not confirmed: the shop marks payment after checking its UPI app.
  if (d.upiLink) {
    gap(6);
    text("Pay by UPI:", MARGIN);
    if (d.shop.upiId) text(`UPI ID: ${d.shop.upiId}`, MARGIN);
    text(d.upiLink, MARGIN, 8);
  }

  gap(6);
  for (const f of d.footer) text(f, MARGIN);

  return pdf.save();
}
