// K07 §1–2. The bill as a pure document. Every number is computed here once and passed through.
// Tax comes only from the stored lines, which the ledger checked against the shop's item-table rules (L5).

import { formatINR } from "../domain/money";
import { computeLine } from "../domain/tax";
import type { Bill } from "../ledger/types";
import { amountInWords } from "./words";
import { upiPayLink } from "./upi";

export type ShopRegime = "regular" | "composition" | "unregistered";

export interface ShopProfile {
  name: string;
  address: string;
  phone: string;
  gstin: string | null;     // printed only when the shop has one (K02 §5)
  stateCode: string | null;
  regime: ShopRegime;
  upiId: string | null;
}

export interface CustomerForBill {
  name: string | null;
  phone: string | null;
  phoneConsent: boolean;    // the phone prints only with recorded consent (L8)
  stateCode: string | null;
}

export interface BillInput {
  shop: ShopProfile;
  bill: Bill;
  customer: CustomerForBill;
  hsnByItem: Record<string, string | null>; // from the shop's item table only (L5)
}

export interface DocLine {
  itemName: string;
  qtyText: string;
  rateText: string;
  hsn: string | null;
  taxablePaise: number;
  taxRatePercent: number | null;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  taxPaise: number;
  linePaise: number;
}

export interface BillDocument {
  number: string;
  status: Bill["status"];
  cancelReason: string | null;
  dateText: string;
  timeText: string;
  shop: ShopProfile;
  customerName: string | null;
  customerPhone: string | null;   // null unless consent was recorded
  customerStateCode: string | null;
  taxColumns: boolean;            // false for unregistered and composition shops (K07 §1)
  intraState: boolean;
  lines: DocLine[];
  totals: {
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    taxPaise: number;
    totalPaise: number;
  };
  totalWords: string;
  gst: { ready: boolean; reasons: string[] };
  footer: string[];
  upiLink: string | null;
}

/** Same state → CGST+SGST. Unknown state on either side → treated as within the shop's state (K02 default). */
export function isIntraState(shopState: string | null, customerState: string | null): boolean {
  if (!shopState || !customerState) return true;
  return shopState === customerState;
}

function dateParts(createdAt: string): { dateText: string; timeText: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(createdAt);
  if (!m) throw new RangeError("bill date must start with YYYY-MM-DD");
  return { dateText: `${m[3]}-${m[2]}-${m[1]}`, timeText: m[4] ? `${m[4]}:${m[5]}` : "" };
}

/** K07 §2: GST-ready only for a regular shop with a GSTIN and a rate and HSN on every line. */
function gstReadiness(shop: ShopProfile, lines: DocLine[]): { ready: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (shop.regime !== "regular") reasons.push("shop is not a regular GST registrant");
  if (shop.regime === "regular" && !shop.gstin) reasons.push("GSTIN not set");
  for (const l of lines) {
    if (l.taxRatePercent === null) reasons.push(`tax not set for ${l.itemName}`);
    else if (!l.hsn) reasons.push(`HSN not set for ${l.itemName}`);
  }
  return { ready: reasons.length === 0, reasons };
}

export function buildBillDocument(input: BillInput): BillDocument {
  const { shop, bill, customer, hsnByItem } = input;
  const taxColumns = shop.regime === "regular";
  const intraState = isIntraState(shop.stateCode, customer.stateCode);
  const { dateText, timeText } = dateParts(bill.createdAt);

  const lines: DocLine[] = bill.lines.map((l) => {
    const t = computeLine({
      qtyBase: l.qtyBase,
      perUnitBase: l.perUnitBase,
      unitPricePaise: l.unitPricePaise,
      taxRatePercent: l.taxRatePercent,
      intraState,
      priceIncludesTax: l.priceIncludesTax === true,
    });
    if (t.taxablePaise !== l.taxablePaise || t.taxPaise !== l.taxPaise || t.linePaise !== l.linePaise) {
      throw new Error(`line ${l.itemName} does not match the tax rules`);
    }
    if (!taxColumns && t.taxPaise !== 0) {
      throw new Error(`shop is ${shop.regime}: ${l.itemName} must be issued with no tax rate`);
    }
    return {
      itemName: l.itemName,
      qtyText: `${l.qty} ${l.unit}`,
      rateText: `${formatINR(l.unitPricePaise, { alwaysPaise: true })}/${l.unit}`,
      hsn: hsnByItem[l.itemName] ?? null,
      taxablePaise: t.taxablePaise,
      taxRatePercent: l.taxRatePercent,
      cgstPaise: t.cgstPaise,
      sgstPaise: t.sgstPaise,
      igstPaise: t.igstPaise,
      taxPaise: t.taxPaise,
      linePaise: t.linePaise,
    };
  });

  const sum = (pick: (l: DocLine) => number) => lines.reduce((s, l) => s + pick(l), 0);
  const totals = {
    taxablePaise: sum((l) => l.taxablePaise),
    cgstPaise: sum((l) => l.cgstPaise),
    sgstPaise: sum((l) => l.sgstPaise),
    igstPaise: sum((l) => l.igstPaise),
    taxPaise: sum((l) => l.taxPaise),
    totalPaise: sum((l) => l.linePaise),
  };
  if (totals.totalPaise !== bill.totalPaise) {
    throw new Error(`bill total ${bill.totalPaise} differs from line sum ${totals.totalPaise}`);
  }

  const footer: string[] = [];
  if (shop.regime === "unregistered") footer.push("Bill (not a GST invoice)");
  if (shop.regime === "composition") footer.push("Composition dealer — tax not charged");
  if (taxColumns && lines.some((l) => l.taxRatePercent === null)) {
    footer.push("tax not set for some items");
  }

  const upiLink =
    shop.upiId && bill.status === "issued" && totals.totalPaise > 0
      ? upiPayLink({ upiId: shop.upiId, payeeName: shop.name, amountPaise: totals.totalPaise, billNumber: bill.number })
      : null;

  return {
    number: bill.number,
    status: bill.status,
    cancelReason: bill.cancelReason,
    dateText,
    timeText,
    shop,
    customerName: customer.name,
    customerPhone: customer.phoneConsent ? customer.phone : null,
    customerStateCode: customer.stateCode,
    taxColumns,
    intraState,
    lines,
    totals,
    totalWords: amountInWords(totals.totalPaise),
    gst: gstReadiness(shop, lines),
    footer,
    upiLink,
  };
}

/** Plain text for SMS, copy, or the share sheet. No network call. */
export function renderBillText(d: BillDocument): string {
  const money = (p: number) => formatINR(p, { alwaysPaise: true });
  const out: string[] = [];
  out.push(d.shop.name, d.shop.address, `Ph: ${d.shop.phone}`);
  if (d.taxColumns && d.shop.gstin) out.push(`GSTIN: ${d.shop.gstin}`);
  out.push(`Bill ${d.number}  ${d.dateText}${d.timeText ? ` ${d.timeText}` : ""}`);
  if (d.status === "cancelled") out.push(`CANCELLED: ${d.cancelReason ?? ""}`);
  const who = [d.customerName ?? "-", d.customerPhone ? `(${d.customerPhone})` : null].filter(Boolean).join(" ");
  out.push(`Customer: ${who}`);
  out.push("");

  d.lines.forEach((l, i) => {
    out.push(`${i + 1}. ${l.itemName}  ${l.qtyText} x ${l.rateText} = ${money(l.taxablePaise)}`);
    if (d.taxColumns) {
      if (l.taxRatePercent === null) {
        out.push("   Tax: tax not set");
      } else {
        const split = d.intraState
          ? `CGST ${money(l.cgstPaise)}, SGST ${money(l.sgstPaise)}`
          : `IGST ${money(l.igstPaise)}`;
        out.push(`   GST ${l.taxRatePercent}%: ${money(l.taxPaise)} (${split})`);
      }
      if (l.hsn) out.push(`   HSN ${l.hsn}`);
    }
  });
  out.push("");

  if (d.taxColumns) {
    out.push(`Taxable value: ${money(d.totals.taxablePaise)}`);
    if (d.intraState) out.push(`CGST: ${money(d.totals.cgstPaise)}  SGST: ${money(d.totals.sgstPaise)}`);
    else out.push(`IGST: ${money(d.totals.igstPaise)}`);
  }
  out.push(`Total: ${money(d.totals.totalPaise)}`);
  out.push(`In words: ${d.totalWords}`);
  if (d.upiLink) out.push(`Pay by UPI: ${d.upiLink}`);
  for (const f of d.footer) out.push(f);
  return out.join("\n");
}
