// CA Export Pack: GSTR-1 Sales Register CSV, Purchase & ITC Register CSV,
// Party Aging CSV, and GST Summary JSON. Pure, integer paise -> formatted rupees for CA tools.
import { computeCustomerAging, type CustomerCreditRule } from "../ledger/creditLimit";
import type { LedgerState } from "../ledger/types";
import type { ShopRegime } from "../billing/bill";
import { computeGstPosition, type GstPosition, type PurchaseBill } from "../purchases/purchases";

const csvEsc = (v: string | number | null | undefined): string => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const toRupees = (paise: number): string => (paise / 100).toFixed(2);

export interface CaExportPack {
  generatedAt: string;
  gstr1SalesCsv: string;
  purchaseItcCsv: string;
  partyAgingCsv: string;
  gstSummaryJson: string;
  gstPosition: GstPosition;
}

export function buildGstr1SalesCsv(
  ledger: LedgerState,
  customers: { id: string; name: string }[],
): string {
  const custNames = new Map(customers.map((c) => [c.id, c.name]));
  const header = [
    "Bill Number", "FY", "Date", "Status", "Customer", "Taxable Value (INR)",
    "CGST (INR)", "SGST (INR)", "IGST (INR)", "Total (INR)", "Tax Missing Flag",
  ].join(",");

  const rows = ledger.bills.map((b) => {
    let taxable = 0;
    let cgst = 0;
    let sgst = 0;
    let unset = false;
    for (const l of b.lines) {
      taxable += l.taxablePaise;
      const c = Math.floor(l.taxPaise / 2);
      cgst += c;
      sgst += l.taxPaise - c;
      if (l.taxRatePercent === null) unset = true;
    }
    return [
      b.number,
      b.fy,
      b.createdAt.slice(0, 10),
      b.status,
      b.customerId ? (custNames.get(b.customerId) ?? b.customerId) : "Walk-in / Cash",
      toRupees(taxable),
      toRupees(cgst),
      toRupees(sgst),
      "0.00",
      toRupees(b.totalPaise),
      unset ? "TAX_NOT_SET" : "OK",
    ].map(csvEsc).join(",");
  });

  return [header, ...rows].join("\n");
}

export function buildPurchaseItcCsv(purchases: PurchaseBill[]): string {
  const header = [
    "Invoice Date", "Invoice Number", "Supplier", "Supplier GSTIN", "Category",
    "Supply Type", "Taxable Value (INR)", "CGST (INR)", "SGST (INR)", "IGST (INR)",
    "Total (INR)", "ITC Eligible", "Status",
  ].join(",");

  const rows = purchases.map((p) => {
    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    for (const l of p.lines) {
      cgst += l.cgstPaise;
      sgst += l.sgstPaise;
      igst += l.igstPaise;
    }
    return [
      p.invoiceDate,
      p.invoiceNumber,
      p.supplierName,
      p.supplierGstin ?? "MISSING",
      p.category,
      p.intraState ? "Intra-State" : "Inter-State",
      toRupees(p.totalTaxablePaise),
      toRupees(cgst),
      toRupees(sgst),
      toRupees(igst),
      toRupees(p.totalPaise),
      p.itcEligible ? "YES" : "NO_BLOCKED",
      p.status,
    ].map(csvEsc).join(",");
  });

  return [header, ...rows].join("\n");
}

export function buildPartyAgingCsv(
  ledger: LedgerState,
  customers: { id: string; name: string }[],
  creditRules: Record<string, CustomerCreditRule>,
  nowIso: string,
): string {
  const header = [
    "Customer", "Total Due (INR)", "0-30 Days (INR)", "31-60 Days (INR)",
    "61-90 Days (INR)", "90+ Days (INR)", "Oldest Unpaid (Days)", "Credit Limit (INR)",
  ].join(",");

  const rows = customers.map((c) => {
    const a = computeCustomerAging(ledger, c.id, nowIso);
    const rule = creditRules[c.id];
    return [
      c.name,
      toRupees(a.totalDuePaise),
      toRupees(a.current0to30),
      toRupees(a.days31to60),
      toRupees(a.days61to90),
      toRupees(a.days90Plus),
      a.oldestUnpaidDays,
      rule?.creditLimitPaise !== null && rule?.creditLimitPaise !== undefined ? toRupees(rule.creditLimitPaise) : "",
    ].map(csvEsc).join(",");
  });

  return [header, ...rows].join("\n");
}

export function buildCaExportPack(opts: {
  shopName: string;
  gstin: string | null;
  regime: ShopRegime;
  ledger: LedgerState;
  purchases: PurchaseBill[];
  customers: { id: string; name: string }[];
  creditRules?: Record<string, CustomerCreditRule>;
  nowIso: string;
}): CaExportPack {
  const gstPosition = computeGstPosition(opts.ledger, opts.purchases, opts.regime);
  const summaryObj = {
    shopName: opts.shopName,
    gstin: opts.gstin,
    regime: opts.regime,
    generatedAt: opts.nowIso,
    note: "Prepared by Lekhni for CA review. Not a filed return.",
    gstSummaryINR: {
      salesTurnover: toRupees(gstPosition.salesTurnoverPaise),
      outputTaxable: toRupees(gstPosition.outputTaxablePaise),
      outputCgst: toRupees(gstPosition.outputCgstPaise),
      outputSgst: toRupees(gstPosition.outputSgstPaise),
      outputIgst: toRupees(gstPosition.outputIgstPaise),
      outputTotalTax: toRupees(gstPosition.outputTaxPaise),
      eligibleItcTotal: toRupees(gstPosition.eligibleItcPaise),
      blockedItcTotal: toRupees(gstPosition.blockedItcPaise),
      netGstPayable: toRupees(gstPosition.netGstPayablePaise),
      itcCarryForward: toRupees(gstPosition.itcCarryForwardPaise),
      taxNotSetBillCount: gstPosition.taxNotSetBillCount,
    },
  };

  return {
    generatedAt: opts.nowIso,
    gstr1SalesCsv: buildGstr1SalesCsv(opts.ledger, opts.customers),
    purchaseItcCsv: buildPurchaseItcCsv(opts.purchases),
    partyAgingCsv: buildPartyAgingCsv(opts.ledger, opts.customers, opts.creditRules ?? {}, opts.nowIso),
    gstSummaryJson: JSON.stringify(summaryObj, null, 2),
    gstPosition,
  };
}
