// Pure FIFO customer aging buckets and credit limit guardrails.
// Integer paise everywhere; no Date.now(), no fetch.
import { balance } from "./ledger";
import type { LedgerState, StoredEntry } from "./types";
import { parseIsoDate } from "../config/tax";

export interface CustomerCreditRule {
  creditLimitPaise: number | null;
  maxOverdueDays: number | null;
}

export interface AgingBuckets {
  current0to30: number;
  days31to60: number;
  days61to90: number;
  days90Plus: number;
  totalDuePaise: number;
  oldestUnpaidDays: number;
}

export interface CreditCheckResult {
  status: "ok" | "warning" | "exceeded";
  currentBalancePaise: number;
  projectedBalancePaise: number;
  limitPaise: number | null;
  oldestOverdueDays: number;
  maxOverdueDays: number | null;
  reasons: ("limit_exceeded" | "near_limit" | "overdue_days_exceeded")[];
}

const DAY_MS = 86_400_000;

function daysBetweenIso(fromIso: string, toIso: string): number {
  const a = parseIsoDate(fromIso.slice(0, 10));
  const b = parseIsoDate(toIso.slice(0, 10));
  if (a === null || b === null) return 0;
  return Math.max(0, Math.round((b - a) / DAY_MS));
}

function reversedIds(entries: StoredEntry[]): Set<string> {
  const rev = new Set<string>();
  for (const e of entries) {
    if (e.kind === "reversal" && e.reversesEntryId) rev.add(e.reversesEntryId);
  }
  return rev;
}

/**
 * Computes FIFO aging buckets (0-30, 31-60, 61-90, 90+ days) for a single customer.
 * Reversed entries are excluded; total active payments settle oldest credit sales first.
 */
export function computeCustomerAging(
  ledger: LedgerState,
  customerId: string,
  nowIso: string,
): AgingBuckets {
  const rev = reversedIds(ledger.entries);
  const custEntries = ledger.entries
    .filter((e) => e.customerId === customerId && !rev.has(e.id) && e.kind !== "reversal")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const credits: { amountPaise: number; createdAt: string }[] = [];
  let totalPaid = 0;

  for (const e of custEntries) {
    if (e.kind === "credit_sale") {
      credits.push({ amountPaise: e.amountPaise, createdAt: e.createdAt });
    } else if (e.kind === "payment") {
      totalPaid += Math.abs(e.amountPaise);
    }
  }

  let current0to30 = 0;
  let days31to60 = 0;
  let days61to90 = 0;
  let days90Plus = 0;
  let oldestUnpaidDays = 0;
  let remainingPayment = totalPaid;

  for (const c of credits) {
    if (remainingPayment >= c.amountPaise) {
      remainingPayment -= c.amountPaise;
      continue;
    }
    const unpaid = c.amountPaise - remainingPayment;
    remainingPayment = 0;
    const age = daysBetweenIso(c.createdAt, nowIso);
    if (age > oldestUnpaidDays) oldestUnpaidDays = age;
    if (age <= 30) current0to30 += unpaid;
    else if (age <= 60) days31to60 += unpaid;
    else if (age <= 90) days61to90 += unpaid;
    else days90Plus += unpaid;
  }

  return {
    current0to30,
    days31to60,
    days61to90,
    days90Plus,
    totalDuePaise: current0to30 + days31to60 + days61to90 + days90Plus,
    oldestUnpaidDays,
  };
}

/**
 * Checks whether adding `proposedCreditPaise` for `customerId` breaches their credit limit
 * or max overdue days guardrail.
 */
export function checkCreditLimit(
  ledger: LedgerState,
  customerId: string,
  proposedCreditPaise: number,
  rule: CustomerCreditRule | null | undefined,
  nowIso: string,
): CreditCheckResult {
  const currentBalancePaise = balance(ledger, customerId);
  const projectedBalancePaise = currentBalancePaise + proposedCreditPaise;
  const aging = computeCustomerAging(ledger, customerId, nowIso);
  const limitPaise = rule?.creditLimitPaise ?? null;
  const maxOverdueDays = rule?.maxOverdueDays ?? null;
  const reasons: CreditCheckResult["reasons"] = [];

  if (limitPaise !== null && limitPaise >= 0) {
    if (projectedBalancePaise > limitPaise) reasons.push("limit_exceeded");
    else if (limitPaise > 0 && projectedBalancePaise >= Math.floor((limitPaise * 85) / 100)) {
      reasons.push("near_limit");
    }
  }
  if (maxOverdueDays !== null && maxOverdueDays >= 0 && aging.totalDuePaise > 0 && aging.oldestUnpaidDays > maxOverdueDays) {
    reasons.push("overdue_days_exceeded");
  }

  const status: CreditCheckResult["status"] =
    reasons.includes("limit_exceeded") || reasons.includes("overdue_days_exceeded")
      ? "exceeded"
      : reasons.includes("near_limit")
        ? "warning"
        : "ok";

  return {
    status,
    currentBalancePaise,
    projectedBalancePaise,
    limitPaise,
    oldestOverdueDays: aging.oldestUnpaidDays,
    maxOverdueDays,
    reasons,
  };
}
