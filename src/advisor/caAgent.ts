// High-Intelligence CA & Tax Accountant Agent:
// 1. Builds a complete CA financial snapshot (GST/ITC, receivables aging, credit breaches, cash runway).
// 2. Generates proactive CA dashboard insights (rule-guaranteed, zero hallucinations).
// 3. Answers interactive chat questions with explicit step-by-step reasoning (uses local deepseek-r1 when available,
//    with a rich deterministic CA reasoning engine fallback when offline).
import { formatINR } from "../domain/money";
import type { Lang, Session } from "../engine/types";
import { TAX_CONFIG } from "../config/tax";
import { balance } from "../ledger/ledger";
import { computeCustomerAging, checkCreditLimit, type AgingBuckets, type CustomerCreditRule } from "../ledger/creditLimit";
import type { CashOnHand } from "../problems/detect";
import { commitmentsOf, type CommitmentState } from "../problems/commitments";
import type { ShopRegime } from "../billing/bill";
import { computeGstPosition, type GstPosition, type PurchaseBill } from "../purchases/purchases";
import type { ModelClient } from "../model/client";
import { ROUTES } from "../model/routing";
import type { ReconciliationSummary } from "../reconcile/reconcile";
import { computeLiveStock, type StockSummary } from "../inventory/stock";
import { speakableInboxBrief, type InboxBatchSummary } from "../inbox/inbox";
import { speakableFollowupPlan, type FollowupPlan } from "../collections/followupAgent";
import { buildGstIntelligence, type GstIntelligenceReport } from "../tax/gstIntelligence";

export interface DebtorSummary {
  customerId: string;
  customerName: string;
  balancePaise: number;
  aging: AgingBuckets;
  creditLimitPaise: number | null;
  limitBreached: boolean;
}

export interface CaSnapshot {
  nowIso: string;
  shopName: string;
  regime: ShopRegime;
  gst: GstPosition;
  receivables: {
    totalDuePaise: number;
    debtorCount: number;
    aging: { current0to30: number; days31to60: number; days61to90: number; days90Plus: number };
    topDebtors: DebtorSummary[];
    breachedCount: number;
  };
  payables: {
    openTotalPaise: number;
    due7DaysPaise: number;
    due30DaysPaise: number;
    openCount: number;
  };
  cash: {
    cashOnHandPaise: number | null;
    cashAsOf: string | null;
    projected7DayGapPaise: number; // > 0 means short
  };
  grossMarginSignal: {
    salesTaxablePaise: number;
    stockPurchaseTaxablePaise: number;
    spreadPaise: number;
  };
  thresholdAlert: {
    turnoverPaise: number;
    limitRupees: number;
    percentUsed: number;
    kind: "gst_registration" | "composition_cap" | "regular_ok";
  };
  reconciliation?: ReconciliationSummary | null;
  stock?: StockSummary;
  inboxSummary?: InboxBatchSummary | null;
  followupPlan?: FollowupPlan | null;
  gstIntel?: GstIntelligenceReport;
}

export interface CaInsight {
  id: string;
  severity: "critical" | "warning" | "good";
  category: "gst" | "cash" | "credit" | "compliance";
  title: string;
  detail: string;
  actionHint: string;
}

export interface CaChatTurn {
  role: "user" | "assistant";
  text: string;
  reasoning?: string[];
  mode?: "llm" | "local-reasoner";
}

export interface CaChatReply {
  answer: string;
  reasoning: string[];
  mode: "llm" | "local-reasoner";
  modelUsed?: string;
}

const money = (p: number) => formatINR(p, { alwaysPaise: true });

function addDaysStr(day: string, days: number): string {
  const ms = Date.parse(`${day}T00:00:00Z`) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function buildCaSnapshot(opts: {
  session: Session;
  shopName?: string;
  regime: ShopRegime;
  purchases: PurchaseBill[];
  commitments: CommitmentState;
  cashOnHand: CashOnHand | null;
  creditRules: Record<string, CustomerCreditRule>;
  nowIso: string;
  reconciliation?: ReconciliationSummary | null;
  stock?: StockSummary;
  inboxSummary?: InboxBatchSummary | null;
  followupPlan?: FollowupPlan | null;
  gstIntel?: GstIntelligenceReport;
}): CaSnapshot {
  const { session, regime, purchases, commitments, cashOnHand, creditRules, nowIso } = opts;
  const today = nowIso.slice(0, 10);
  const in7 = addDaysStr(today, 7);
  const in30 = addDaysStr(today, 30);

  const gst = computeGstPosition(session.ledger, purchases, regime);

  const agingTotals = { current0to30: 0, days31to60: 0, days61to90: 0, days90Plus: 0 };
  const debtors: DebtorSummary[] = [];
  let totalDuePaise = 0;
  let breachedCount = 0;

  for (const c of session.customers) {
    const bal = balance(session.ledger, c.id);
    if (bal <= 0) continue;
    totalDuePaise += bal;
    const aging = computeCustomerAging(session.ledger, c.id, nowIso);
    agingTotals.current0to30 += aging.current0to30;
    agingTotals.days31to60 += aging.days31to60;
    agingTotals.days61to90 += aging.days61to90;
    agingTotals.days90Plus += aging.days90Plus;
    const rule = creditRules[c.id];
    const check = checkCreditLimit(session.ledger, c.id, 0, rule, nowIso);
    const limitBreached = check.status === "exceeded";
    if (limitBreached) breachedCount += 1;
    debtors.push({
      customerId: c.id,
      customerName: c.name,
      balancePaise: bal,
      aging,
      creditLimitPaise: rule?.creditLimitPaise ?? null,
      limitBreached,
    });
  }
  debtors.sort((a, b) => b.balancePaise - a.balancePaise);

  const openPayables = commitmentsOf(commitments).filter((c) => c.status === "open");
  let openTotalPaise = 0;
  let due7DaysPaise = 0;
  let due30DaysPaise = 0;
  for (const p of openPayables) {
    openTotalPaise += p.amountPaise;
    if (p.dueDate <= in7) due7DaysPaise += p.amountPaise;
    if (p.dueDate <= in30) due30DaysPaise += p.amountPaise;
  }

  const cashPaise = cashOnHand ? cashOnHand.paise : null;
  const projected7DayGapPaise = cashPaise !== null ? Math.max(0, due7DaysPaise - cashPaise) : 0;

  const stockPurchaseTaxablePaise = purchases
    .filter((p) => p.status === "recorded" && p.category === "stock")
    .reduce((s, p) => s + p.totalTaxablePaise, 0);

  const limitRupees =
    regime === "unregistered"
      ? TAX_CONFIG.registrationThresholdGoodsRupees.value
      : regime === "composition"
        ? TAX_CONFIG.compositionTraderLimitRupees.value
        : TAX_CONFIG.compositionTraderLimitRupees.value;
  const turnoverRupees = Math.floor(gst.salesTurnoverPaise / 100);
  const percentUsed = limitRupees > 0 ? Math.round((turnoverRupees * 100) / limitRupees) : 0;

  return {
    nowIso,
    shopName: opts.shopName ?? session.shop.id,
    regime,
    gst,
    receivables: {
      totalDuePaise,
      debtorCount: debtors.length,
      aging: agingTotals,
      topDebtors: debtors.slice(0, 5),
      breachedCount,
    },
    payables: {
      openTotalPaise,
      due7DaysPaise,
      due30DaysPaise,
      openCount: openPayables.length,
    },
    cash: {
      cashOnHandPaise: cashPaise,
      cashAsOf: cashOnHand?.asOf ?? null,
      projected7DayGapPaise,
    },
    grossMarginSignal: {
      salesTaxablePaise: gst.outputTaxablePaise,
      stockPurchaseTaxablePaise,
      spreadPaise: gst.outputTaxablePaise - stockPurchaseTaxablePaise,
    },
    thresholdAlert: {
      turnoverPaise: gst.salesTurnoverPaise,
      limitRupees,
      percentUsed,
      kind:
        regime === "unregistered"
          ? "gst_registration"
          : regime === "composition"
            ? "composition_cap"
            : "regular_ok",
    },
    reconciliation: opts.reconciliation ?? null,
    stock: computeLiveStock({ items: session.items, ledger: session.ledger, purchases }),
    inboxSummary: opts.inboxSummary ?? null,
    followupPlan: opts.followupPlan ?? null,
    gstIntel: buildGstIntelligence({
      ledger: session.ledger,
      purchases,
      items: session.items,
      regime,
      nowIso,
    }),
  };
}

/**
 * Generates proactive CA & tax accountant dashboard cards from the verified snapshot.
 */
export function analyzeAsCa(snap: CaSnapshot, lang: Lang = "en"): CaInsight[] {
  const insights: CaInsight[] = [];
  const hi = lang === "hinglish" || lang === "hi";

  // 1. Blocked ITC (money left on the table!)
  if (snap.regime === "regular" && snap.gst.blockedItcPaise > 0) {
    const names = snap.gst.blockedItcInvoices.slice(0, 2).map((b) => `${b.supplierName} (${b.invoiceNumber})`).join(", ");
    insights.push({
      id: "ca-blocked-itc",
      severity: "critical",
      category: "gst",
      title: hi ? `₹${(snap.gst.blockedItcPaise / 100).toFixed(0)} का ITC अटका है` : `${money(snap.gst.blockedItcPaise)} ITC blocked`,
      detail: `${snap.gst.blockedItcInvoices.length} purchase bill(s) (${names}) are missing a valid supplier GSTIN, so you cannot claim their Input Tax Credit.`,
      actionHint: "Add supplier GSTIN on those purchase bills to reduce your Net GST Payable.",
    });
  }

  // 2. Net GST Payable / Credit summary
  if (snap.regime === "regular") {
    if (snap.gst.netGstPayablePaise > 0) {
      insights.push({
        id: "ca-net-gst",
        severity: "warning",
        category: "gst",
        title: `Net GST Payable: ${money(snap.gst.netGstPayablePaise)}`,
        detail: `Output GST ${money(snap.gst.outputTaxPaise)} minus Eligible ITC ${money(snap.gst.eligibleItcPaise)}.`,
        actionHint: "Keep this cash aside before the 20th GSTR-3B due date and verify GSTR-2B with your CA.",
      });
    } else if (snap.gst.itcCarryForwardPaise > 0) {
      insights.push({
        id: "ca-itc-credit",
        severity: "good",
        category: "gst",
        title: `ITC Credit Buffer: ${money(snap.gst.itcCarryForwardPaise)}`,
        detail: `Eligible ITC (${money(snap.gst.eligibleItcPaise)}) exceeds Output GST (${money(snap.gst.outputTaxPaise)}).`,
        actionHint: "Zero cash GST outflow right now; excess ITC carries forward.",
      });
    }
  }

  // 3. Tax-not-set bills blocking clean GSTR-1
  if (snap.gst.taxNotSetBillCount > 0) {
    insights.push({
      id: "ca-tax-unset",
      severity: "warning",
      category: "compliance",
      title: `${snap.gst.taxNotSetBillCount} bill(s) marked "tax not set"`,
      detail: "Items without a saved GST rate leave these invoices incomplete for GSTR-1 review.",
      actionHint: "Set item tax rates in Setup so future bills compute CGST/SGST cleanly.",
    });
  }

  // 4. Cash runway vs 7-day payables
  if (snap.cash.projected7DayGapPaise > 0) {
    const top = snap.receivables.topDebtors[0];
    insights.push({
      id: "ca-cash-gap",
      severity: "critical",
      category: "cash",
      title: `7-day cash gap: ${money(snap.cash.projected7DayGapPaise)}`,
      detail: `You have ${money(snap.payables.due7DaysPaise)} due in 7 days against ${money(snap.cash.cashOnHandPaise ?? 0)} cash on hand.`,
      actionHint: top
        ? `Prioritise collecting ${money(top.balancePaise)} from ${top.customerName} today.`
        : "Collect overdue udhaar or defer non-urgent supplier payments.",
    });
  } else if (snap.cash.cashOnHandPaise === null && snap.payables.openTotalPaise > 0) {
    insights.push({
      id: "ca-cash-unknown",
      severity: "warning",
      category: "cash",
      title: "Cash on hand not updated",
      detail: `You have ${money(snap.payables.openTotalPaise)} in open payables, but no cash-in-hand figure is recorded.`,
      actionHint: "Update today's cash balance so your 7-day working capital check is accurate.",
    });
  }

  // 5. Credit limit breaches & 60+ day aging
  const oldOverdue = snap.receivables.aging.days61to90 + snap.receivables.aging.days90Plus;
  if (snap.receivables.breachedCount > 0 || oldOverdue > 0) {
    insights.push({
      id: "ca-credit-risk",
      severity: snap.receivables.breachedCount > 0 ? "critical" : "warning",
      category: "credit",
      title:
        snap.receivables.breachedCount > 0
          ? `${snap.receivables.breachedCount} customer(s) over credit limit`
          : `${money(oldOverdue)} overdue > 60 days`,
      detail: `61-90d: ${money(snap.receivables.aging.days61to90)} | 90+d: ${money(snap.receivables.aging.days90Plus)}.`,
      actionHint: "Send a Party Statement PDF on WhatsApp and pause new udhaar until settled.",
    });
  }

  // 6. Bank & UPI Reconciliation risks
  const rec = snap.reconciliation;
  if (rec && (rec.unmatchedCount > 0 || rec.reviewCount > 0)) {
    insights.push({
      id: "ca-reconcile-risk",
      severity: rec.unmatchedCreditsPaise > 0 || rec.unmatchedDebitsPaise > 0 ? "warning" : "good",
      category: "compliance",
      title: `Bank/UPI: ${rec.exactCount} matched, ${rec.unmatchedCount} unmatched`,
      detail: rec.risks[0] ?? `${rec.reviewCount} transaction(s) need confirmation before posting to khata.`,
      actionHint: "Review and 1-tap confirm matched payments in the Bank & UPI Reconciler below.",
    });
  }

  // 7. Low / Out-of-stock inventory alert
  if (snap.stock && (snap.stock.outOfStockCount > 0 || snap.stock.lowStockCount > 0)) {
    const lowNames = snap.stock.rows
      .filter((r) => r.status !== "ok")
      .slice(0, 3)
      .map((r) => `${r.itemName} (${r.availableQty} ${r.unit})`)
      .join(", ");
    insights.push({
      id: "ca-low-stock",
      severity: snap.stock.outOfStockCount > 0 ? "warning" : "good",
      category: "cash",
      title: `Stock alert: ${snap.stock.outOfStockCount} out, ${snap.stock.lowStockCount} low`,
      detail: `Low/empty items: ${lowNames}.`,
      actionHint: "Reorder fast-moving stock if cash runway permits.",
    });
  }

  // 8. Threshold proximity
  if (snap.thresholdAlert.kind !== "regular_ok" && snap.thresholdAlert.percentUsed >= 75) {
    insights.push({
      id: "ca-threshold",
      severity: snap.thresholdAlert.percentUsed >= 95 ? "critical" : "warning",
      category: "compliance",
      title: `${snap.thresholdAlert.percentUsed}% of ${snap.thresholdAlert.kind === "gst_registration" ? "GST registration" : "Composition"} limit`,
      detail: `Recorded turnover is ${money(snap.thresholdAlert.turnoverPaise)} against ₹${snap.thresholdAlert.limitRupees.toLocaleString("en-IN")}.`,
      actionHint: "Review regime transition timing with your CA before crossing the threshold.",
    });
  }

  if (insights.length === 0) {
    insights.push({
      id: "ca-all-clear",
      severity: "good",
      category: "compliance",
      title: "Books & GST look clean",
      detail: `Receivables: ${money(snap.receivables.totalDuePaise)} | Net GST: ${money(snap.gst.netGstPayablePaise)}.`,
      actionHint: "You can export the CA Pack anytime for month-end review.",
    });
  }

  return insights;
}

/**
 * Deterministic multi-step CA reasoning fallback (works offline with zero model dependencies).
 */
export function reasonLocallyAsCa(question: string, snap: CaSnapshot): CaChatReply {
  const q = question.toLowerCase();
  const reasoning: string[] = [];

  const isGst = /\b(gst|tax|itc|input|output|gstr|cgst|sgst|igst|rate)\b/.test(q);
  const isCash = /\b(cash|pay|payable|runway|afford|shortage|liquid|supplier|due)\b/.test(q);
  const isCredit = /\b(collect|udhaar|overdue|aging|age|limit|customer|party|who|debtor|risk)\b/.test(q);
  const isCa = /\b(ca|accountant|export|audit|ready|missing|fix)\b/.test(q);
  const isMargin = /\b(profit|margin|sale|purchase|stock|spread)\b/.test(q);
  const isReconcile = /\b(bank|upi|reconcil|utr|update|risk)\b/.test(q);
  const isInbox = /\b(inbox|email|mail|whatsapp|arriv|received)\b/.test(q);
  const isFollowup = /\b(follow|remind|chase)\b/.test(q);

  if (isInbox && snap.inboxSummary) {
    const inb = snap.inboxSummary;
    reasoning.push(`Scanned Universal Financial Inbox: ${inb.newCount} active items (${inb.autoMatchedCount} auto-matched, ${inb.needsReviewCount} need review).`);
    reasoning.push(`GST bills: ${inb.purchaseBillsCount} (${money(inb.itcUnlockedPaise)} ITC eligible); UPI credits matched: ${money(inb.matchedCreditsPaise)}.`);
    return {
      answer: speakableInboxBrief(inb, "en"),
      reasoning,
      mode: "local-reasoner",
    };
  }

  if (isFollowup && snap.followupPlan) {
    const fp = snap.followupPlan;
    reasoning.push(`Evaluated ${fp.tasks.length} customers with open udhaar (${fp.urgentCount} urgent).`);
    if (fp.tasks[0]) {
      reasoning.push(`Top priority: ${fp.tasks[0].customerName} (${money(fp.tasks[0].balancePaise)}, ${fp.tasks[0].reason}).`);
    }
    return {
      answer: speakableFollowupPlan(fp, "en"),
      reasoning,
      mode: "local-reasoner",
    };
  }

  if (isReconcile && snap.reconciliation) {
    const rec = snap.reconciliation;
    reasoning.push(`Scanned ${rec.items.length} bank/UPI entries: ${rec.exactCount} exact matches, ${rec.reviewCount} need review, ${rec.unmatchedCount} unmatched, ${rec.duplicateCount} duplicates skipped.`);
    reasoning.push(`Totals: ${money(rec.totalCreditsPaise)} credits, ${money(rec.totalDebitsPaise)} debits.`);
    for (const r of rec.risks) reasoning.push(`Risk: ${r}`);
    const riskText = rec.risks.length > 0 ? ` Risks: ${rec.risks.join(" ")}` : " No major reconciliation risks found.";
    return {
      answer: `Bank & UPI Reconciliation: ${rec.exactCount} entries matched automatically (${money(rec.totalCreditsPaise)} in, ${money(rec.totalDebitsPaise)} out).${riskText}`,
      reasoning,
      mode: "local-reasoner",
    };
  }

  if (isGst) {
    reasoning.push(`Checked ${snap.gst.issuedBillCount} issued sales bills: Output GST = ${money(snap.gst.outputTaxPaise)} on ${money(snap.gst.outputTaxablePaise)} taxable sales.`);
    reasoning.push(`Checked ${snap.gst.purchaseCount} recorded purchase bills: Eligible ITC = ${money(snap.gst.eligibleItcPaise)}, Blocked ITC = ${money(snap.gst.blockedItcPaise)}.`);
    if (snap.gst.blockedItcPaise > 0) {
      reasoning.push(`Found ${snap.gst.blockedItcInvoices.length} purchase invoice(s) with tax paid but missing/invalid supplier GSTIN.`);
    }
    const netText =
      snap.regime !== "regular"
        ? `Your shop is in ${snap.regime} mode, so regular Output-minus-ITC GST doesn't apply.`
        : snap.gst.netGstPayablePaise > 0
          ? `Your Net GST Payable is ${money(snap.gst.netGstPayablePaise)} (Output ${money(snap.gst.outputTaxPaise)} − Eligible ITC ${money(snap.gst.eligibleItcPaise)}).`
          : `You have an ITC credit buffer of ${money(snap.gst.itcCarryForwardPaise)} (zero net cash GST payable right now).`;
    const blockedNote =
      snap.gst.blockedItcPaise > 0
        ? ` Note: ${money(snap.gst.blockedItcPaise)} of ITC is currently blocked because ${snap.gst.blockedItcInvoices.map((b) => b.supplierName).join(", ")} is missing a valid GSTIN—adding it saves that tax.`
        : "";
    return { answer: netText + blockedNote, reasoning, mode: "local-reasoner" };
  }

  if (isCash) {
    const cash = snap.cash.cashOnHandPaise;
    reasoning.push(`Cash on hand: ${cash !== null ? money(cash) : "not recorded"}.`);
    reasoning.push(`Open payables: ${money(snap.payables.openTotalPaise)} total (${money(snap.payables.due7DaysPaise)} due in 7 days, ${money(snap.payables.due30DaysPaise)} due in 30 days).`);
    reasoning.push(`Receivables available to collect: ${money(snap.receivables.totalDuePaise)} across ${snap.receivables.debtorCount} customers.`);
    const top = snap.receivables.topDebtors[0];
    const gapMsg =
      cash === null
        ? `You have ${money(snap.payables.due7DaysPaise)} due in the next 7 days, but cash on hand isn't entered yet.`
        : snap.cash.projected7DayGapPaise > 0
          ? `Watch out: 7-day payables (${money(snap.payables.due7DaysPaise)}) exceed cash on hand (${money(cash)}) by ${money(snap.cash.projected7DayGapPaise)}.`
          : `You are covered for the next 7 days: ${money(cash)} cash on hand covers ${money(snap.payables.due7DaysPaise)} due.`;
    const collectHint = top ? ` Top collection target: ${top.customerName} (${money(top.balancePaise)}).` : "";
    return { answer: gapMsg + collectHint, reasoning, mode: "local-reasoner" };
  }

  if (isCredit) {
    reasoning.push(`Scanned ${snap.receivables.debtorCount} customers with positive udhaar totaling ${money(snap.receivables.totalDuePaise)}.`);
    reasoning.push(`FIFO aging: 0-30d ${money(snap.receivables.aging.current0to30)}, 31-60d ${money(snap.receivables.aging.days31to60)}, 61-90d ${money(snap.receivables.aging.days61to90)}, 90+d ${money(snap.receivables.aging.days90Plus)}.`);
    reasoning.push(`Credit limit / overdue guardrails breached by ${snap.receivables.breachedCount} customer(s).`);
    const top3 = snap.receivables.topDebtors
      .slice(0, 3)
      .map((d) => `${d.customerName}: ${money(d.balancePaise)}${d.limitBreached ? " (OVER LIMIT)" : ""}`)
      .join("; ");
    return {
      answer: snap.receivables.debtorCount === 0
        ? "All customer khatas are settled right now (₹0 due)."
        : `Total udhaar due is ${money(snap.receivables.totalDuePaise)} (${money(snap.receivables.aging.days61to90 + snap.receivables.aging.days90Plus)} is >60 days old). Top dues: ${top3}.`,
      reasoning,
      mode: "local-reasoner",
    };
  }

  if (isMargin) {
    reasoning.push(`Sales taxable value: ${money(snap.grossMarginSignal.salesTaxablePaise)} across ${snap.gst.issuedBillCount} bills.`);
    reasoning.push(`Recorded stock purchases (taxable): ${money(snap.grossMarginSignal.stockPurchaseTaxablePaise)}.`);
    return {
      answer: `Taxable sales are ${money(snap.grossMarginSignal.salesTaxablePaise)} vs. recorded stock purchases of ${money(snap.grossMarginSignal.stockPurchaseTaxablePaise)} (gross spread: ${money(snap.grossMarginSignal.spreadPaise)}).`,
      reasoning,
      mode: "local-reasoner",
    };
  }

  if (isCa) {
    reasoning.push(`Checked GSTR-1 readiness: ${snap.gst.issuedBillCount} issued bills, ${snap.gst.taxNotSetBillCount} with 'tax not set'.`);
    reasoning.push(`Checked Purchase/ITC register: ${snap.gst.purchaseCount} bills, ${snap.gst.blockedItcInvoices.length} missing supplier GSTIN.`);
    const issues: string[] = [];
    if (snap.gst.taxNotSetBillCount > 0) issues.push(`${snap.gst.taxNotSetBillCount} sales bill(s) have 'tax not set'`);
    if (snap.gst.blockedItcInvoices.length > 0) issues.push(`${snap.gst.blockedItcInvoices.length} purchase bill(s) are missing supplier GSTIN (${money(snap.gst.blockedItcPaise)} ITC blocked)`);
    return {
      answer: issues.length > 0
        ? `Before sending the CA Export Pack, fix: ${issues.join(" and ")}. Once updated, download the GSTR-1 Sales CSV, Purchase ITC CSV, and Party Aging CSV from the CA Pack.`
        : `Your books look clean for CA review (${snap.gst.issuedBillCount} sales bills, ${snap.gst.purchaseCount} purchase bills). You can export the CA Pack right away.`,
      reasoning,
      mode: "local-reasoner",
    };
  }

  // Default: complete "What is my current state?" executive CA briefing
  reasoning.push(`Evaluated Cash (${snap.cash.cashOnHandPaise !== null ? money(snap.cash.cashOnHandPaise) : "unset"}), Payables 7d (${money(snap.payables.due7DaysPaise)}), Receivables (${money(snap.receivables.totalDuePaise)}).`);
  reasoning.push(`Evaluated GST (${snap.regime}): Output ${money(snap.gst.outputTaxPaise)}, Eligible ITC ${money(snap.gst.eligibleItcPaise)}, Net Payable ${money(snap.gst.netGstPayablePaise)}.`);
  reasoning.push(`Checked ${snap.receivables.breachedCount} credit limit breaches and ${snap.gst.blockedItcInvoices.length} blocked-ITC invoices.`);

  const parts = [
    `Here is your current CA snapshot for ${snap.shopName}:`,
    `• Receivables: ${money(snap.receivables.totalDuePaise)} across ${snap.receivables.debtorCount} customers (${snap.receivables.breachedCount} over credit limit).`,
    `• Cash & Payables: ${snap.cash.cashOnHandPaise !== null ? money(snap.cash.cashOnHandPaise) : "Not set"} cash on hand vs. ${money(snap.payables.due7DaysPaise)} due in 7 days.`,
    `• GST (${snap.regime}): Output ${money(snap.gst.outputTaxPaise)}, Eligible ITC ${money(snap.gst.eligibleItcPaise)}, Net Payable ${money(snap.gst.netGstPayablePaise)}${snap.gst.blockedItcPaise > 0 ? ` (${money(snap.gst.blockedItcPaise)} ITC blocked — add supplier GSTIN!)` : ""}.`,
  ];
  return { answer: parts.join("\n"), reasoning, mode: "local-reasoner" };
}

/**
 * Interactive CA Agent chat: tries local reasoning LLM (deepseek-r1:8b with think: true) if a ModelClient
 * is supplied, and cleanly falls back to `reasonLocallyAsCa` if unavailable.
 */
export async function chatWithCaAgent(
  question: string,
  snap: CaSnapshot,
  history: CaChatTurn[],
  opts: { client?: ModelClient | null; timeoutMs?: number } = {},
): Promise<CaChatReply> {
  const client = opts.client ?? null;
  if (!client) return reasonLocallyAsCa(question, snap);

  const model = ROUTES.reason.model;
  const system = [
    "You are a sharp, practical Indian Chartered Accountant (CA) and tax advisor for an SMB.",
    "Answer strictly using the exact numbers in the provided JSON snapshot. Never invent figures.",
    "Never use the words: filed, submitted, approved, guaranteed.",
    "Respond in JSON with keys: reasoning (array of short 1-line deduction steps) and answer (concise, actionable CA advice).",
  ].join(" ");

  const compactSnap = {
    shopName: snap.shopName,
    regime: snap.regime,
    gst: {
      outputTaxINR: (snap.gst.outputTaxPaise / 100).toFixed(2),
      eligibleItcINR: (snap.gst.eligibleItcPaise / 100).toFixed(2),
      blockedItcINR: (snap.gst.blockedItcPaise / 100).toFixed(2),
      netGstPayableINR: (snap.gst.netGstPayablePaise / 100).toFixed(2),
      itcCarryForwardINR: (snap.gst.itcCarryForwardPaise / 100).toFixed(2),
      taxNotSetBillCount: snap.gst.taxNotSetBillCount,
      blockedInvoices: snap.gst.blockedItcInvoices.map((b) => ({
        supplier: b.supplierName, inv: b.invoiceNumber, taxINR: (b.taxPaise / 100).toFixed(2),
      })),
    },
    receivables: {
      totalDueINR: (snap.receivables.totalDuePaise / 100).toFixed(2),
      debtorCount: snap.receivables.debtorCount,
      breachedCount: snap.receivables.breachedCount,
      agingINR: {
        d0_30: (snap.receivables.aging.current0to30 / 100).toFixed(2),
        d31_60: (snap.receivables.aging.days31to60 / 100).toFixed(2),
        d61_90: (snap.receivables.aging.days61to90 / 100).toFixed(2),
        d90_plus: (snap.receivables.aging.days90Plus / 100).toFixed(2),
      },
      topDebtors: snap.receivables.topDebtors.map((d) => ({
        name: d.customerName, dueINR: (d.balancePaise / 100).toFixed(2), limitBreached: d.limitBreached,
      })),
    },
    payables: {
      openTotalINR: (snap.payables.openTotalPaise / 100).toFixed(2),
      due7DaysINR: (snap.payables.due7DaysPaise / 100).toFixed(2),
    },
    cashOnHandINR: snap.cash.cashOnHandPaise !== null ? (snap.cash.cashOnHandPaise / 100).toFixed(2) : null,
  };

  const recent = history.slice(-4).map((t) => `${t.role}: ${t.text}`).join("\n");
  const userPrompt = `SNAPSHOT:\n${JSON.stringify(compactSnap)}\n\nRECENT_CHAT:\n${recent}\n\nQUESTION: ${question}`;

  try {
    const raw = await client.chat({
      model,
      system,
      user: userPrompt,
      think: true,
      numPredict: 450,
      timeoutMs: opts.timeoutMs ?? 12000,
      schema: {
        type: "object",
        properties: {
          reasoning: { type: "array", items: { type: "string" } },
          answer: { type: "string" },
        },
        required: ["reasoning", "answer"],
      },
    });
    const parsed = JSON.parse(raw) as { reasoning?: string[]; answer?: string };
    if (typeof parsed.answer === "string" && parsed.answer.trim().length > 0) {
      const forbidden = /\b(filed|submitted|approved|guaranteed)\b/i;
      if (!forbidden.test(parsed.answer)) {
        return {
          answer: parsed.answer.trim(),
          reasoning: Array.isArray(parsed.reasoning) ? parsed.reasoning.map(String) : [],
          mode: "llm",
          modelUsed: model,
        };
      }
    }
  } catch {
    // Fall back cleanly to deterministic CA reasoner
  }

  return reasonLocallyAsCa(question, snap);
}
