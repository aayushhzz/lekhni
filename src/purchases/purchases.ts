// Pure Purchase Bills, Expenses & Net GST / Input Tax Credit (ITC) engine.
// Integer paise everywhere; no Date.now(), no fetch.
import { assertPaise } from "../domain/money";
import { financialYearOf } from "../ledger/ledger";
import type { Bill, LedgerState } from "../ledger/types";
import type { ShopRegime } from "../billing/bill";

export type PurchaseCategory = "stock" | "expense" | "asset";

export interface PurchaseLineInput {
  itemName: string;
  hsn?: string | null;
  qty?: number;
  taxablePaise: number;
  taxRatePercent: number;
}

export interface PurchaseLine {
  itemName: string;
  hsn: string | null;
  qty: number;
  taxablePaise: number;
  taxRatePercent: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  linePaise: number;
}

export interface PurchaseBill {
  id: string;
  shopId: string;
  fy: string;
  supplierName: string;
  supplierGstin: string | null;
  invoiceNumber: string;
  invoiceDate: string; // YYYY-MM-DD
  category: PurchaseCategory;
  intraState: boolean;
  lines: PurchaseLine[];
  totalTaxablePaise: number;
  totalTaxPaise: number;
  totalPaise: number;
  itcEligible: boolean;
  status: "recorded" | "cancelled";
  createdAt: string;
  note: string | null;
}

export interface GstPosition {
  regime: ShopRegime;
  issuedBillCount: number;
  taxNotSetBillCount: number;
  salesTurnoverPaise: number;
  outputTaxablePaise: number;
  outputCgstPaise: number;
  outputSgstPaise: number;
  outputIgstPaise: number;
  outputTaxPaise: number;
  purchaseCount: number;
  purchaseTaxablePaise: number;
  purchaseTotalPaise: number;
  eligibleItcPaise: number;
  eligibleItcCgstPaise: number;
  eligibleItcSgstPaise: number;
  eligibleItcIgstPaise: number;
  blockedItcPaise: number;
  blockedItcInvoices: { id: string; supplierName: string; invoiceNumber: string; taxPaise: number }[];
  netGstPayablePaise: number;
  itcCarryForwardPaise: number;
}

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function isValidGstin(gstin: string | null | undefined): boolean {
  if (!gstin) return false;
  return GSTIN_RE.test(gstin.trim().toUpperCase());
}

export function stateCodeFromGstin(gstin: string | null | undefined): string | null {
  if (!isValidGstin(gstin)) return null;
  return gstin!.trim().slice(0, 2);
}

export function computePurchaseLine(input: PurchaseLineInput, intraState: boolean): PurchaseLine {
  assertPaise(input.taxablePaise);
  if (input.taxablePaise < 0) throw new RangeError("taxablePaise must be >= 0");
  if (!Number.isFinite(input.taxRatePercent) || input.taxRatePercent < 0 || input.taxRatePercent > 28) {
    throw new RangeError(`invalid taxRatePercent: ${input.taxRatePercent}`);
  }
  const taxPaise = Math.round((input.taxablePaise * input.taxRatePercent) / 100);
  const cgstPaise = intraState ? Math.floor(taxPaise / 2) : 0;
  const sgstPaise = intraState ? taxPaise - cgstPaise : 0;
  const igstPaise = intraState ? 0 : taxPaise;
  return {
    itemName: input.itemName.trim() || "Purchase item",
    hsn: input.hsn?.trim() || null,
    qty: input.qty && input.qty > 0 ? input.qty : 1,
    taxablePaise: input.taxablePaise,
    taxRatePercent: input.taxRatePercent,
    cgstPaise,
    sgstPaise,
    igstPaise,
    linePaise: input.taxablePaise + taxPaise,
  };
}

export interface BuildPurchaseInput {
  id: string;
  shopId: string;
  supplierName: string;
  supplierGstin?: string | null;
  invoiceNumber: string;
  invoiceDate: string;
  category?: PurchaseCategory;
  shopStateCode?: string | null;
  intraState?: boolean;
  lines: PurchaseLineInput[];
  createdAt: string;
  note?: string | null;
}

export function buildPurchaseBill(input: BuildPurchaseInput): PurchaseBill {
  const gstin = input.supplierGstin?.trim().toUpperCase() || null;
  const supplierState = stateCodeFromGstin(gstin);
  const intraState = input.intraState ?? (
    input.shopStateCode && supplierState ? input.shopStateCode === supplierState : true
  );
  const lines = input.lines.map((l) => computePurchaseLine(l, intraState));
  const totalTaxablePaise = lines.reduce((s, l) => s + l.taxablePaise, 0);
  const totalTaxPaise = lines.reduce((s, l) => s + l.cgstPaise + l.sgstPaise + l.igstPaise, 0);
  const totalPaise = lines.reduce((s, l) => s + l.linePaise, 0);
  const itcEligible = isValidGstin(gstin) && totalTaxPaise > 0;
  return {
    id: input.id,
    shopId: input.shopId,
    fy: financialYearOf(`${input.invoiceDate}T00:00:00+05:30`),
    supplierName: input.supplierName.trim() || "Supplier",
    supplierGstin: gstin,
    invoiceNumber: input.invoiceNumber.trim() || input.id,
    invoiceDate: input.invoiceDate,
    category: input.category ?? "stock",
    intraState,
    lines,
    totalTaxablePaise,
    totalTaxPaise,
    totalPaise,
    itcEligible,
    status: "recorded",
    createdAt: input.createdAt,
    note: input.note?.trim() || null,
  };
}

export function billHasUnsetTax(bill: Bill): boolean {
  return bill.lines.some((l) => l.taxRatePercent === null);
}

/**
 * Computes the complete Output GST, Input Tax Credit (ITC), blocked ITC, and Net GST Payable
 * for the shop's current ledger bills and recorded purchase bills.
 */
export function computeGstPosition(
  ledger: LedgerState,
  purchases: PurchaseBill[],
  regime: ShopRegime,
  opts: { fromDate?: string; toDate?: string } = {},
): GstPosition {
  const inRange = (isoOrDate: string) => {
    const day = isoOrDate.slice(0, 10);
    if (opts.fromDate && day < opts.fromDate) return false;
    if (opts.toDate && day > opts.toDate) return false;
    return true;
  };

  const issuedBills = ledger.bills.filter((b) => b.status === "issued" && inRange(b.createdAt));
  let salesTurnoverPaise = 0;
  let outputTaxablePaise = 0;
  let outputCgstPaise = 0;
  let outputSgstPaise = 0;
  const outputIgstPaise = 0;
  let outputTaxPaise = 0;
  let taxNotSetBillCount = 0;

  for (const b of issuedBills) {
    salesTurnoverPaise += b.totalPaise;
    if (billHasUnsetTax(b)) taxNotSetBillCount += 1;
    for (const l of b.lines) {
      outputTaxablePaise += l.taxablePaise;
      outputTaxPaise += l.taxPaise;
      const cgst = Math.floor(l.taxPaise / 2);
      outputCgstPaise += cgst;
      outputSgstPaise += l.taxPaise - cgst;
    }
  }

  const activePurchases = purchases.filter((p) => p.status === "recorded" && inRange(p.invoiceDate));
  let purchaseTaxablePaise = 0;
  let purchaseTotalPaise = 0;
  let eligibleItcPaise = 0;
  let eligibleItcCgstPaise = 0;
  let eligibleItcSgstPaise = 0;
  let eligibleItcIgstPaise = 0;
  let blockedItcPaise = 0;
  const blockedItcInvoices: GstPosition["blockedItcInvoices"] = [];

  for (const p of activePurchases) {
    purchaseTaxablePaise += p.totalTaxablePaise;
    purchaseTotalPaise += p.totalPaise;
    if (regime === "regular" && p.itcEligible && isValidGstin(p.supplierGstin)) {
      eligibleItcPaise += p.totalTaxPaise;
      for (const l of p.lines) {
        eligibleItcCgstPaise += l.cgstPaise;
        eligibleItcSgstPaise += l.sgstPaise;
        eligibleItcIgstPaise += l.igstPaise;
      }
    } else if (regime === "regular" && p.totalTaxPaise > 0) {
      blockedItcPaise += p.totalTaxPaise;
      blockedItcInvoices.push({
        id: p.id,
        supplierName: p.supplierName,
        invoiceNumber: p.invoiceNumber,
        taxPaise: p.totalTaxPaise,
      });
    }
  }

  const netGstPayablePaise = regime === "regular" ? Math.max(0, outputTaxPaise - eligibleItcPaise) : 0;
  const itcCarryForwardPaise = regime === "regular" ? Math.max(0, eligibleItcPaise - outputTaxPaise) : 0;

  return {
    regime,
    issuedBillCount: issuedBills.length,
    taxNotSetBillCount,
    salesTurnoverPaise,
    outputTaxablePaise,
    outputCgstPaise,
    outputSgstPaise,
    outputIgstPaise,
    outputTaxPaise,
    purchaseCount: activePurchases.length,
    purchaseTaxablePaise,
    purchaseTotalPaise,
    eligibleItcPaise,
    eligibleItcCgstPaise,
    eligibleItcSgstPaise,
    eligibleItcIgstPaise,
    blockedItcPaise,
    blockedItcInvoices,
    netGstPayablePaise,
    itcCarryForwardPaise,
  };
}
