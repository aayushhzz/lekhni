import "regenerator-runtime/runtime.js";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import fontkit from "@pdf-lib/fontkit";
import { computeLine } from "../domain/tax";
import { formatINR } from "../domain/money";
import { perUnitBase, toBase } from "../domain/units";
import { emptyLedger, issueBill } from "../ledger/ledger";
import type { Bill, BillLine } from "../ledger/types";
import { buildBillDocument, type BillDocument, type CustomerForBill, type ShopProfile } from "../billing/bill";
import { billPrintedText, renderBillPdf, uncoveredCharacters, wrapText } from "./billPdf";
import { PDFDocument, StandardFonts } from "pdf-lib";

const here = dirname(fileURLToPath(import.meta.url));
const FONT = new Uint8Array(readFileSync(join(here, "fonts", "NotoSansDevanagari_400Regular.ttf")));
const cmap = fontkit.create(FONT) as unknown as { hasGlyphForCodePoint(cp: number): boolean; layout(s: string): { glyphs: { id: number }[] } };

const shop: ShopProfile = {
  name: "शर्मा किराना भंडार",
  address: "Lajpat Nagar, Delhi",
  phone: "9999900000",
  gstin: "07AAAAA0000A1Z5",
  stateCode: "07",
  regime: "regular",
  upiId: "sharma@examplebank",
};
const hindiCustomer: CustomerForBill = { name: "राम कुमार शर्मा", phone: "9876500000", phoneConsent: true, stateCode: "07" };

function makeLine(name: string, qty: number, unit: string, unitPricePaise: number, taxRatePercent: number | null): BillLine {
  const u = toBase(qty, unit);
  const pu = perUnitBase(unit);
  if (!u || pu === null) throw new Error(`bad unit ${unit}`);
  const t = computeLine({ qtyBase: u.qtyBase, perUnitBase: pu, unitPricePaise, taxRatePercent, intraState: true });
  return { itemName: name, qty, unit, qtyBase: u.qtyBase, perUnitBase: pu, unitPricePaise, taxRatePercent, taxablePaise: t.taxablePaise, taxPaise: t.taxPaise, linePaise: t.linePaise };
}

function issue(lines: BillLine[], customerId: string | null = null): Bill {
  const totalPaise = lines.reduce((s, l) => s + l.linePaise, 0);
  const state = issueBill(emptyLedger(), {
    shopId: "shop-1", billId: "bill-1", entryId: "entry-1", prefix: "KB", fy: "2026-27",
    kind: "cash", customerId, lines, totalPaise,
    createdAt: "2026-11-29T10:30:00+05:30", confirmedByUser: true, intraState: true,
  });
  return state.bills[0];
}

function docFor(over: { customer?: CustomerForBill; itemName?: string; shopProfile?: ShopProfile } = {}): BillDocument {
  const lines = [
    makeLine(over.itemName ?? "आटा", 5, "kg", 30000, 5),
    makeLine("Sugar", 1, "kg", 4500, 5),
  ];
  return buildBillDocument({
    shop: over.shopProfile ?? shop,
    bill: issue(lines, "c1"),
    customer: over.customer ?? hindiCustomer,
    hsnByItem: { "आटा": "1101", Sugar: "1701" },
  });
}

describe("Devanagari check (K07 §3)", () => {
  it("the bundled font has a glyph for every Devanagari character in a Hindi customer's bill", () => {
    const d = docFor();
    const hindi = ["राम कुमार शर्मा", "शर्मा किराना भंडार", "आटा"];
    for (const s of hindi) {
      expect(uncoveredCharacters(cmap, s)).toEqual([]);
    }
    // The bill as a whole: every printed string is covered, including the rupee sign.
    const missing = billPrintedText(d).flatMap((t) => uncoveredCharacters(cmap, t));
    expect(missing).toEqual([]);
    expect(billPrintedText(d).some((t) => t.includes("₹"))).toBe(true);
  });

  it("shaping produces no .notdef (glyph 0) for the Hindi names", () => {
    for (const s of ["राम कुमार शर्मा", "शर्मा किराना भंडार"]) {
      const glyphs = (cmap as unknown as { layout(s: string): { glyphs: { id: number }[] } }).layout(s).glyphs;
      expect(glyphs.length).toBeGreaterThan(0);
      expect(glyphs.filter((g) => g.id === 0)).toEqual([]);
    }
  });

  it("renders a PDF with a Hindi customer name and shop name", async () => {
    const bytes = await renderBillPdf(docFor(), FONT);
    const head = new TextDecoder().decode(bytes.slice(0, 8));
    expect(head.startsWith("%PDF-")).toBe(true);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(pdf.getTitle()).toBe("Bill KB/2026-27/0001");
  });

  it("refuses to print a character the font cannot draw, rather than print a broken one", async () => {
    const d = docFor({ customer: { ...hindiCustomer, name: "राम 😀" } });
    await expect(renderBillPdf(d, FONT)).rejects.toThrow(RangeError);
  });
});

describe("renderBillPdf (K07 §1–4)", () => {
  it("a regular shop bill with tax columns, UPI request and footer renders one page", async () => {
    const d = docFor();
    expect(d.taxColumns).toBe(true);
    expect(d.upiLink).not.toBeNull();
    const bytes = await renderBillPdf(d, FONT);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
  });

  it("an unregistered shop bill renders with the not-a-GST-invoice footer and no tax columns", async () => {
    const d = buildBillDocument({
      shop: { ...shop, regime: "unregistered", gstin: null, upiId: null },
      bill: issue([makeLine("आटा", 1, "kg", 4000, null)]),
      customer: { name: null, phone: null, phoneConsent: false, stateCode: null },
      hsnByItem: {},
    });
    expect(d.taxColumns).toBe(false);
    expect(d.footer).toContain("Bill (not a GST invoice)");
    expect(d.upiLink).toBeNull();
    await expect(renderBillPdf(d, FONT)).resolves.toBeInstanceOf(Uint8Array);
  });

  it("a long Hindi item name wraps across lines and many items add a second page", async () => {
    const lines = Array.from({ length: 60 }, (_, i) => makeLine(`आइटम नंबर ${i + 1} बहुत लंबा नाम`, 1, "pc", 1000, 5));
    const d = buildBillDocument({
      shop, bill: issue(lines), customer: hindiCustomer, hsnByItem: {},
    });
    const bytes = await renderBillPdf(d, FONT);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(1);
  });

  it("a cancelled bill keeps its number and prints the cancel reason", async () => {
    const issued = issue([makeLine("Sugar", 1, "kg", 4500, 5)]);
    const cancelled: Bill = { ...issued, status: "cancelled", cancelReason: "galti se bana" };
    const d = buildBillDocument({ shop, bill: cancelled, customer: hindiCustomer, hsnByItem: {} });
    expect(d.number).toBe(issued.number);
    expect(d.upiLink).toBeNull();
    expect(billPrintedText(d)).toContain("galti se bana");
    await expect(renderBillPdf(d, FONT)).resolves.toBeInstanceOf(Uint8Array);
  });

  it("the printed text is the bill document's text: numbers are not computed in the PDF layer", () => {
    const d = docFor();
    const printed = billPrintedText(d);
    expect(printed).toContain(formatINR(d.totals.totalPaise, { alwaysPaise: true }));
    expect(printed).toContain(d.totalWords);
  });
});

describe("wrapText", () => {
  it("keeps each line within the width, using the embedded font's measurements", async () => {
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    const font = await pdf.embedFont(FONT, { subset: true });
    const text = "राम कुमार शर्मा किराना भंडार लाजपत नगर दिल्ली नई दुकान";
    const lines = wrapText(font, text, 10, 80);
    expect(lines.length).toBeGreaterThan(1);
    for (const ln of lines) expect(font.widthOfTextAtSize(ln, 10)).toBeLessThanOrEqual(80);
    expect(lines.join(" ").replace(/\s+/g, " ")).toBe(text);
  });

  it("splits one word that is wider than the line", async () => {
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const lines = wrapText(font, "A".repeat(60), 10, 50);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join("")).toBe("A".repeat(60));
  });
});
