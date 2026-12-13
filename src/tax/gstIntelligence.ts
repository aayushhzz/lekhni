// GST Intelligence for CA Value: rate-slab breakdown, HSN-wise summary (GSTR-1 Table 12),
// B2B vs B2C split, ITC recovery potential, and CA Readiness Score (0-100).
import { formatINR } from "../domain/money";
import type { Item } from "../engine/types";
import type { LedgerState } from "../ledger/types";
import { taxConfigVerified, TAX_CONFIG } from "../config/tax";
import type { ShopRegime } from "../billing/bill";
import { computeGstPosition, isValidGstin, type PurchaseBill } from "../purchases/purchases";

export interface RateSlabRow {
  rateLabel: string; // "18%", "12%", "unset"
  taxablePaise: number;
  outputTaxPaise: number;
  inputItcPaise: number;
}

export interface HsnRow {
  hsn: string; // "MISSING" if item has no HSN
  taxablePaise: number;
  taxPaise: number;
  totalPaise: number;
  lineCount: number;
}

export interface GstIntelligenceReport {
  regime: ShopRegime;
  readinessScore: number; // 0-100
  byRate: RateSlabRow[];
  hsnSummary: HsnRow[];
  missingHsnLineCount: number;
  taxNotSetBillCount: number;
  blockedItcPaise: number;
  netGstPayablePaise: number;
  itcCarryForwardPaise: number;
  taxConfigOk: boolean;
  caNotes: string[];
}

export function buildGstIntelligence(opts: {
  ledger: LedgerState;
  purchases: PurchaseBill[];
  items: Item[];
  regime: ShopRegime;
  nowIso: string;
}): GstIntelligenceReport {
  const pos = computeGstPosition(opts.ledger, opts.purchases, opts.regime);
  const hsnByItem = new Map(opts.items.map((it) => [it.name.trim().toLowerCase(), it.hsn?.trim() || null]));

  const rateMap = new Map<string, RateSlabRow>();
  const hsnMap = new Map<string, HsnRow>();
  let missingHsnLineCount = 0;

  const ensureRate = (label: string) => {
    let r = rateMap.get(label);
    if (!r) {
      r = { rateLabel: label, taxablePaise: 0, outputTaxPaise: 0, inputItcPaise: 0 };
      rateMap.set(label, r);
    }
    return r;
  };

  for (const b of opts.ledger.bills) {
    if (b.status !== "issued") continue;
    for (const l of b.lines) {
      const rateLabel = l.taxRatePercent === null ? "unset" : `${l.taxRatePercent}%`;
      const rr = ensureRate(rateLabel);
      rr.taxablePaise += l.taxablePaise;
      rr.outputTaxPaise += l.taxPaise;

      const hsn = hsnByItem.get(l.itemName.trim().toLowerCase()) ?? null;
      const hsnKey = hsn || "MISSING";
      if (!hsn) missingHsnLineCount++;
      let hr = hsnMap.get(hsnKey);
      if (!hr) {
        hr = { hsn: hsnKey, taxablePaise: 0, taxPaise: 0, totalPaise: 0, lineCount: 0 };
        hsnMap.set(hsnKey, hr);
      }
      hr.taxablePaise += l.taxablePaise;
      hr.taxPaise += l.taxPaise;
      hr.totalPaise += l.linePaise;
      hr.lineCount += 1;
    }
  }

  for (const p of opts.purchases) {
    if (p.status !== "recorded" || opts.regime !== "regular" || !p.itcEligible || !isValidGstin(p.supplierGstin)) {
      continue;
    }
    for (const l of p.lines) {
      const rr = ensureRate(`${l.taxRatePercent}%`);
      rr.inputItcPaise += l.cgstPaise + l.sgstPaise + l.igstPaise;
    }
  }

  const taxConfigOk = taxConfigVerified(TAX_CONFIG, { asOf: opts.nowIso.slice(0, 10) });
  let score = 100;
  const caNotes: string[] = [];

  if (pos.taxNotSetBillCount > 0) {
    score -= Math.min(35, pos.taxNotSetBillCount * 15);
    caNotes.push(`${pos.taxNotSetBillCount} sales bill(s) have "tax not set" lines — update item GST rates before GSTR-1 review.`);
  }
  if (pos.blockedItcPaise > 0) {
    score -= 25;
    caNotes.push(`${formatINR(pos.blockedItcPaise, { alwaysPaise: true })} ITC is blocked due to missing supplier GSTINs.`);
  }
  if (missingHsnLineCount > 0) {
    score -= Math.min(20, missingHsnLineCount * 5);
    caNotes.push(`${missingHsnLineCount} billed line(s) are missing an HSN code for Table 12 summary.`);
  }
  if (!taxConfigOk) {
    score -= 20;
    caNotes.push("Tax thresholds need CA verification (verifiedOn date missing or >180 days old).");
  }
  if (caNotes.length === 0) {
    caNotes.push("All sales bills, HSN codes, and supplier ITC GSTINs look ready for CA review.");
  }

  return {
    regime: opts.regime,
    readinessScore: Math.max(0, score),
    byRate: [...rateMap.values()].sort((a, b) => a.rateLabel.localeCompare(b.rateLabel)),
    hsnSummary: [...hsnMap.values()].sort((a, b) => b.totalPaise - a.totalPaise),
    missingHsnLineCount,
    taxNotSetBillCount: pos.taxNotSetBillCount,
    blockedItcPaise: pos.blockedItcPaise,
    netGstPayablePaise: pos.netGstPayablePaise,
    itcCarryForwardPaise: pos.itcCarryForwardPaise,
    taxConfigOk,
    caNotes,
  };
}
