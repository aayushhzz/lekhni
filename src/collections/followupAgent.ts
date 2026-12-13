// Proactive Client Follow-Up Agent: prioritizes overdue customers, broken promises,
// and credit-limit breaches, and drafts escalation-appropriate WhatsApp/voice follow-ups.
import { formatINR } from "../domain/money";
import type { Customer, Lang } from "../engine/types";
import { checkCreditLimit, computeCustomerAging, type CustomerCreditRule } from "../ledger/creditLimit";
import { balance } from "../ledger/ledger";
import type { LedgerState } from "../ledger/types";
import { project, type CollectionsState } from "./state";

export type FollowupPriority = "urgent" | "follow_up" | "gentle";
export type FollowupTone = "polite" | "firm" | "statement_escalation";

export interface FollowupTask {
  customerId: string;
  customerName: string;
  balancePaise: number;
  oldestDays: number;
  priority: FollowupPriority;
  tone: FollowupTone;
  reason: string;
  draftMessage: string;
  recommendStatementPdf: boolean;
  score: number;
}

export interface FollowupPlan {
  tasks: FollowupTask[];
  urgentCount: number;
  totalRecoverablePaise: number;
}

const money = (p: number) => formatINR(p, { alwaysPaise: true });

export function buildFollowupPlan(opts: {
  shopName: string;
  upiId?: string | null;
  ledger: LedgerState;
  customers: Customer[];
  collections: CollectionsState;
  creditRules: Record<string, CustomerCreditRule>;
  nowIso: string;
  lang: Lang;
}): FollowupPlan {
  const today = opts.nowIso.slice(0, 10);
  const reminders = project(opts.collections);
  const promiseByCust = new Map<string, string>();
  for (const r of reminders) {
    if (r.status === "promised" && r.promisedOn) {
      promiseByCust.set(r.customerId, r.promisedOn);
    }
  }

  const tasks: FollowupTask[] = [];
  let totalRecoverablePaise = 0;

  for (const c of opts.customers) {
    const bal = balance(opts.ledger, c.id);
    if (bal <= 0) continue;
    totalRecoverablePaise += bal;

    const aging = computeCustomerAging(opts.ledger, c.id, opts.nowIso);
    const rule = opts.creditRules[c.id];
    const limitCheck = checkCreditLimit(opts.ledger, c.id, 0, rule, opts.nowIso);
    const promisedOn = promiseByCust.get(c.id) ?? null;
    const brokenPromise = promisedOn !== null && promisedOn < today;

    let priority: FollowupPriority = "gentle";
    let tone: FollowupTone = "polite";
    let reason = `Due ${money(bal)} (${aging.oldestUnpaidDays}d)`;
    let score = bal / 100 + aging.oldestUnpaidDays * 10;

    if (brokenPromise) {
      priority = "urgent";
      tone = "firm";
      reason = `Promise dated ${promisedOn} overdue (${money(bal)})`;
      score += 5000;
    } else if (limitCheck.status === "exceeded") {
      priority = "urgent";
      tone = "statement_escalation";
      reason = `Over credit limit (${money(bal)}, oldest ${aging.oldestUnpaidDays}d)`;
      score += 4500;
    } else if (aging.days61to90 + aging.days90Plus > 0) {
      priority = "urgent";
      tone = "statement_escalation";
      reason = `${aging.oldestUnpaidDays}d overdue (${money(bal)})`;
      score += 4000;
    } else if (aging.days31to60 > 0 || limitCheck.status === "warning") {
      priority = "follow_up";
      tone = "firm";
      reason = aging.days31to60 > 0 ? `31–60d overdue (${money(bal)})` : `Near credit limit (${money(bal)})`;
      score += 2000;
    }

    const upiLine = opts.upiId ? ` UPI: ${opts.upiId}` : "";
    let draftMessage: string;
    if (opts.lang === "hinglish" || opts.lang === "hi") {
      if (tone === "statement_escalation") {
        draftMessage = `Namaste ${c.name}, ${opts.shopName} se. Aapka ${money(bal)} ka hisaab ${aging.oldestUnpaidDays} din se baaki hai. Kripya attached statement check karke jaldi payment karein.${upiLine}`;
      } else if (tone === "firm") {
        draftMessage = `Namaste ${c.name}, ${opts.shopName} se reminder: aapka ${money(bal)} balance due hai. Kripya aaj payment clear karne ka plan bata dein.${upiLine}`;
      } else {
        draftMessage = `Namaste ${c.name}, ${opts.shopName} se. Aapka ${money(bal)} ka bill balance pending hai. Suvidha anusar payment kar dein.${upiLine}`;
      }
    } else {
      if (tone === "statement_escalation") {
        draftMessage = `Hello ${c.name}, from ${opts.shopName}. Your balance of ${money(bal)} is overdue by ${aging.oldestUnpaidDays} days. Please review the attached party statement and settle at the earliest.${upiLine}`;
      } else if (tone === "firm") {
        draftMessage = `Hello ${c.name}, reminder from ${opts.shopName}: ${money(bal)} is currently due. Kindly confirm when we can expect payment.${upiLine}`;
      } else {
        draftMessage = `Hello ${c.name}, gentle reminder from ${opts.shopName} regarding your pending balance of ${money(bal)}.${upiLine}`;
      }
    }

    tasks.push({
      customerId: c.id,
      customerName: c.name,
      balancePaise: bal,
      oldestDays: aging.oldestUnpaidDays,
      priority,
      tone,
      reason,
      draftMessage,
      recommendStatementPdf: tone === "statement_escalation",
      score,
    });
  }

  tasks.sort((a, b) => b.score - a.score);
  return {
    tasks,
    urgentCount: tasks.filter((t) => t.priority === "urgent").length,
    totalRecoverablePaise,
  };
}

export function speakableFollowupPlan(plan: FollowupPlan, lang: Lang): string {
  if (plan.tasks.length === 0) {
    return lang === "hi" ? "आज किसी ग्राहक से वसूली बाकी नहीं है।" : "No client follow-ups needed today. All khatas are clear.";
  }
  const top = plan.tasks[0];
  if (lang === "hinglish" || lang === "hi") {
    return `Aaj ${plan.tasks.length} customers ko follow-up karna hai, jisme ${plan.urgentCount} urgent hain. Sabse pehle ${top.customerName} se ${money(top.balancePaise)} lena hai (${top.reason}).`;
  }
  return `You have ${plan.tasks.length} client follow-ups today (${plan.urgentCount} urgent), totaling ${money(plan.totalRecoverablePaise)}. Top priority: ${top.customerName} for ${money(top.balancePaise)} (${top.reason}).`;
}
