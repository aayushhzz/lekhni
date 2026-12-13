// Pure HTML renderers & state helpers for the Voice-First SMB Financial Intelligence (K19, K21, K22, K23, K29).
import { buildBriefing, renderBriefing, type Briefing } from "../briefing/briefing";
import { BRIEFING_CONFIG } from "../briefing/config";
import type { Advice } from "../advisor/advise";
import { emptyMemory, type AdvisorMemory } from "../advisor/memory";
import { buildContextPack, nameLookup, type ContextPack } from "../advisor/pack";
import { ruleSuggestions, type Suggestion } from "../advisor/rules";
import { formatINR } from "../domain/money";
import type { Lang } from "../engine/types";
import { detectProblems, type Detection, type ShortageAlert } from "../problems/detect";
import { commitmentsOf, type Commitment } from "../problems/commitments";
import { renderAlert } from "../problems/render";
import { next as nextReminder, project, type CollectionsState } from "../collections/state";
import { draftReminder } from "../collections/templates";
import { whatsAppLink } from "../share/whatsapp";
import { PRESET_LIST } from "./presets";
import type { BusinessType, Profile, Saved } from "./state";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface ReminderDraft {
  reminderId: string;
  customerId: string;
  customerName: string;
  balancePaise: number;
  text: string;
  waUrl: string;
}

export interface IntelSnapshot {
  briefing: Briefing;
  detection: Detection;
  pack: ContextPack;
  names: Map<string, string>;
  openCommitments: Commitment[];
  fallbackAdvice: Advice;
}

export function computeIntel(saved: Saved, nowIso: string): IntelSnapshot | null {
  const s = saved.session;
  if (!s) return null;
  const commitments = saved.commitments ?? { events: [] };
  const reminders = saved.reminders ?? { events: [] };
  const cashOnHand = saved.cashOnHand ?? null;
  const recs = (saved.customerRecords && saved.customerRecords.length > 0)
    ? saved.customerRecords
    : s.customers.map((c) => ({
        id: c.id, shopId: s.shop.id, name: c.name, phone: null, consent: null,
        deletedAt: null, source: "typed" as const, aliases: [], contactRef: null, whatsappOptIn: null,
      }));

  const briefing = buildBriefing(s.ledger, s.customers, s.items, nowIso, "Asia/Kolkata", BRIEFING_CONFIG);
  const detection = detectProblems(s.ledger, s.customers, commitments, reminders, cashOnHand, nowIso);
  const pack = buildContextPack(s.ledger, recs, s.items, commitments, reminders, cashOnHand, nowIso);
  const names = nameLookup(recs);
  const floor = ruleSuggestions(pack, names, s.lang);

  return {
    briefing,
    detection,
    pack,
    names,
    openCommitments: commitmentsOf(commitments).filter((c) => c.status === "open"),
    fallbackAdvice: {
      mode: "basic",
      shown: floor.slice(0, 3),
      more: Math.max(0, floor.length - 3),
      dropped: 0,
    },
  };
}

export function presetSwitcherHtml(activeType: BusinessType): string {
  return `<div class="preset-bar" role="group" aria-label="Business preset switcher">
    <span class="preset-label">Persona:</span>
    ${PRESET_LIST.map((p) =>
      `<button type="button" class="preset-pill" data-act="switch-preset" data-preset="${p.id}" aria-pressed="${p.id === activeType}">${esc(p.badge)}</button>`
    ).join("")}
  </div>`;
}

function signalLabel(code: "collections" | "dues_age" | "concentration", lang: Lang): string {
  if (lang === "hi") {
    return code === "collections" ? "वसूली" : code === "dues_age" ? "पुराना बकाया" : "एक ग्राहक हिस्सा";
  }
  return code === "collections" ? "Collections (7d)" : code === "dues_age" ? "Overdue share" : "Top client share";
}

export function briefingCardHtml(b: Briefing, lang: Lang): string {
  const sigs = b.health.map((sig) => {
    const pct = sig.basisPaise > 0 ? `${Math.round((sig.valuePaise * 100) / sig.basisPaise)}%` : "0%";
    return `<span class="health-pill ${sig.status}">${esc(signalLabel(sig.code, lang))}: <strong>${pct}</strong></span>`;
  }).join("");

  return `<div class="panel intel-card">
    <div class="panel-head">
      <h2>${lang === "hi" ? "सुबह का हिसाब" : "Morning Briefing"} (${esc(b.date)})</h2>
      <button type="button" class="link-btn" data-act="speak-briefing">Listen</button>
    </div>
    <div class="briefing-metrics">
      <div><span class="metric-label">Yesterday Sales</span><strong>${formatINR(b.salesPaise)}</strong></div>
      <div><span class="metric-label">Cash Collected</span><strong>${formatINR(b.cashCollectedPaise)}</strong></div>
      <div><span class="metric-label">Total Receivables</span><strong class="due-text">${formatINR(b.totalOutstandingPaise)}</strong></div>
    </div>
    <div class="health-row">${sigs}</div>
  </div>`;
}

export function cashRadarHtml(saved: Saved, snap: IntelSnapshot, addPayableOpen: boolean): string {
  const shortage = snap.detection.alerts.find((a): a is ShortageAlert => a.code === "cash_shortage");
  const cashStr = saved.cashOnHand ? formatINR(saved.cashOnHand.paise) : "Not set";
  const nameById = new Map((saved.session?.customers ?? []).map((c) => [c.id, c.name]));

  let body = "";
  if (shortage && shortage.status === "short") {
    const coverNames = shortage.cover.map((c) => `${nameById.get(c.customerId) ?? c.customerId} (${formatINR(c.balancePaise)})`).join(", ");
    body = `<div class="radar-alert ${shortage.severity}">
      <div class="radar-head">
        <strong>Cash Shortfall: ${formatINR(shortage.shortfallPaise)}</strong>
        <span>Due ${esc(shortage.dueDate)}</span>
      </div>
      <p class="radar-math">Need ${formatINR(shortage.needPaise)} · Cash ${formatINR(shortage.cashOnHandPaise)} + Promised ${formatINR(shortage.promisesPaise)} = ${formatINR(shortage.havePaise)}</p>
      ${coverNames ? `<p class="radar-cover">Collect from: ${esc(coverNames)}</p>` : ""}
    </div>`;
  } else if (shortage && shortage.status === "unknown") {
    body = `<p class="empty-note">${esc(renderAlert(shortage, nameById, saved.session?.lang ?? "en"))}</p>`;
  } else if (snap.openCommitments.length > 0) {
    body = `<p class="radar-ok">Cash + promises cover upcoming payables (${formatINR(snap.openCommitments.reduce((s, c) => s + c.amountPaise, 0))}).</p>`;
  } else {
    body = `<p class="empty-note">Add upcoming supplier bills or rent to monitor cash runway.</p>`;
  }

  const list = snap.openCommitments.length > 0
    ? `<ul class="commitment-list">${snap.openCommitments.map((c) =>
        `<li class="commitment-row">
          <span><strong>${esc(c.label)}</strong> · due ${esc(c.dueDate)}</span>
          <span class="commitment-right">
            <strong>${formatINR(c.amountPaise)}</strong>
            <button type="button" class="mini-btn" data-act="mark-commitment-paid" data-id="${esc(c.id)}">Paid</button>
          </span>
        </li>`
      ).join("")}</ul>`
    : "";

  const form = addPayableOpen
    ? `<form class="inline-form" data-form="add-commitment">
        <input name="label" required placeholder="Supplier / Expense (e.g. Havells Bill)">
        <div class="inline-form-row">
          <input name="amount" required inputmode="decimal" placeholder="Amount ₹">
          <input name="dueDate" type="date" required value="${esc(snap.briefing.date)}">
          <button type="submit" class="btn-primary">Save</button>
        </div>
      </form>`
    : "";

  return `<div class="panel intel-card">
    <div class="panel-head">
      <h2>Cash-Shortage Radar</h2>
      <div class="panel-actions">
        <span class="cash-chip">Cash: <strong>${cashStr}</strong></span>
        <button type="button" class="link-btn" data-act="toggle-payable-form">${addPayableOpen ? "Close" : "+ Payable"}</button>
      </div>
    </div>
    ${body}
    ${list}
    ${form}
    <form class="cash-update-row" data-form="update-cash">
      <input name="cash" inputmode="decimal" placeholder="Update cash on hand (₹)">
      <button type="submit" class="mini-btn">Update Cash</button>
    </form>
  </div>`;
}

function actionLabel(s: Suggestion): string {
  switch (s.action.opens) {
    case "k21_draft": return "Draft Reminder →";
    case "k20_question": return "Ask AI →";
    case "k22_commitment": return "Add Payable →";
    case "customer_view": return "Add Phone →";
    case "item_view": return "Review Catalog →";
  }
}

export function advisorCardHtml(advice: Advice, loading: boolean): string {
  const badge = loading
    ? `<span class="ai-badge thinking">Reasoning…</span>`
    : advice.mode === "model"
      ? `<span class="ai-badge model">AI · deepseek-r1:8b</span>`
      : `<span class="ai-badge rule">Verified Rules</span>`;

  const cards = advice.shown.length === 0
    ? `<p class="empty-note">All caught up — no urgent financial risks detected.</p>`
    : `<ul class="advisor-list">${advice.shown.map((s) =>
        `<li class="advisor-item">
          <div class="advisor-copy">
            <span class="advisor-type">${esc(s.type.replace("_", " "))}</span>
            <p>${esc(s.reason)}</p>
          </div>
          <div class="advisor-btns">
            <button type="button" class="btn-secondary advisor-go" data-act="advisor-act" data-id="${esc(s.id)}">${esc(actionLabel(s))}</button>
            <button type="button" class="mini-dismiss" data-act="advisor-dismiss" data-id="${esc(s.id)}" aria-label="Dismiss">×</button>
          </div>
        </li>`
      ).join("")}</ul>`;

  const proof = advice.dropped > 0
    ? `100% local · PII stripped (IDs only) · verifier blocked ${advice.dropped} ungrounded item(s)`
    : "100% local · PII stripped (IDs only) · byte-for-byte number verifier active";

  return `<div class="panel intel-card advisor-panel">
    <div class="panel-head">
      <h2>AI Financial Advisor</h2>
      <div class="panel-actions">
        ${badge}
        <button type="button" class="link-btn" data-act="advisor-refresh">Refresh</button>
      </div>
    </div>
    ${cards}
    ${advice.more > 0 ? `<p class="empty-note advisor-more">+${advice.more} more</p>` : ""}
    <p class="radar-math">${esc(proof)}</p>
  </div>`;
}

export function prepareReminderDraft(saved: Saved, customerId: string, nowIso: string): ReminderDraft | null {
  const s = saved.session;
  const profile: Profile | null = saved.profile;
  if (!s || !profile) return null;
  const rec = (saved.customerRecords ?? []).find((r) => r.id === customerId);
  if (!rec) return null;
  const snap = computeIntel(saved, nowIso);
  if (!snap) return null;
  const overdue = snap.briefing.overdue.find((o) => o.customerId === customerId);
  if (!overdue) return null;
  const reminders: CollectionsState = saved.reminders ?? { events: [] };
  const existing = project(reminders).find((r) => r.customerId === customerId);
  const text = draftReminder({
    lang: s.lang,
    level: (existing?.level ?? 1) as 1 | 2 | 3,
    shopName: profile.name,
    customerName: rec.name,
    balancePaise: overdue.balancePaise,
    upiId: profile.upiId,
  });
  return {
    reminderId: existing?.id ?? `rem-${customerId}`,
    customerId,
    customerName: rec.name,
    balancePaise: overdue.balancePaise,
    text,
    waUrl: whatsAppLink(rec.phone, Boolean(rec.consent), text) ?? "#",
  };
}

export function reminderDraftModalHtml(draft: ReminderDraft, defaultPromiseDate: string): string {
  return `<div class="panel intel-card draft-card">
    <div class="panel-head">
      <h2>Payment Reminder Draft — ${esc(draft.customerName)}</h2>
      <button type="button" class="link-btn" data-act="draft-close">Close</button>
    </div>
    <p class="draft-amount">Due: <strong>${formatINR(draft.balancePaise)}</strong></p>
    <pre class="draft-text">${esc(draft.text)}</pre>
    <div class="draft-actions">
      <a class="btn-primary" href="${esc(draft.waUrl)}" target="_blank" rel="noopener" data-act="draft-shared" data-id="${esc(draft.customerId)}" data-rem="${esc(draft.reminderId)}">Open WhatsApp →</a>
      <button type="button" class="btn-secondary" data-act="draft-copy" data-id="${esc(draft.customerId)}">Copy Message</button>
    </div>
    <form class="promise-row" data-form="record-promise" data-id="${esc(draft.customerId)}" data-rem="${esc(draft.reminderId)}">
      <label>Client promised to pay by:</label>
      <input type="date" name="promisedOn" required value="${esc(defaultPromiseDate)}">
      <button type="submit" class="mini-btn">Save Promise</button>
    </form>
  </div>`;
}

export function recordReminderEvent(
  state: CollectionsState,
  event: Parameters<typeof nextReminder>[1],
  nowIso: string,
): CollectionsState {
  return nextReminder(state, event, nowIso);
}

const BRIEFING_RE = /\b(morning briefing|briefing|subah ka hisaab|kal ka hisaab|hisaab sunao|sunao|सुबह का हिसाब|सुनाओ)\b/i;
const CASH_RE = /\b(cash check|shortage|koi dikkat|कैश चेक|कमी)\b/i;
const ADVISE_RE = /\b(what should i do|kya karna chahiye|suggestions|advisor|advice|क्या करना चाहिए|सुझाव)\b/i;
const REMIND_RE = /\b(remind|reminder|yaad dilao|याद दिलाओ|रिमाइंडर)\b/i;

export type VoiceIntelMatch =
  | { kind: "briefing"; spoken: string }
  | { kind: "cash"; spoken: string }
  | { kind: "advise"; spoken: string; advice: Advice }
  | { kind: "remind"; spoken: string; draft: ReminderDraft };

export function matchVoiceIntel(
  text: string,
  saved: Saved,
  advice: Advice | null,
  nowIso: string,
): VoiceIntelMatch | null {
  const s = saved.session;
  if (!s) return null;
  const snap = computeIntel(saved, nowIso);
  if (!snap) return null;

  if (REMIND_RE.test(text)) {
    const lower = text.toLowerCase();
    const target = s.customers.find((c) => {
      const name = c.name.toLowerCase();
      return lower.includes(name) || name.split(/\s+/).some((w) => w.length >= 3 && lower.includes(w));
    }) ?? s.customers.find((c) => snap.briefing.overdue.some((o) => o.customerId === c.id));
    if (target) {
      const draft = prepareReminderDraft(saved, target.id, nowIso);
      if (draft) {
        return {
          kind: "remind",
          draft,
          spoken: `Reminder draft ready for ${draft.customerName} (${formatINR(draft.balancePaise)}). Tap Open WhatsApp to send.`,
        };
      }
    }
  }
  if (BRIEFING_RE.test(text)) {
    return { kind: "briefing", spoken: renderBriefing(snap.briefing, s.customers, s.lang).join(" ") };
  }
  if (CASH_RE.test(text)) {
    const nameById = new Map(s.customers.map((c) => [c.id, c.name]));
    const shortage = snap.detection.alerts.find((a) => a.code === "cash_shortage");
    if (shortage) return { kind: "cash", spoken: renderAlert(shortage, nameById, s.lang) };
    const openTotal = snap.openCommitments.reduce((sum, c) => sum + c.amountPaise, 0);
    return {
      kind: "cash",
      spoken: openTotal > 0
        ? `Cash on hand covers upcoming payables of ${formatINR(openTotal)}.`
        : "No upcoming payables logged yet. Add a payable to check cash runway.",
    };
  }
  if (ADVISE_RE.test(text)) {
    const res = advice ?? snap.fallbackAdvice;
    const top = res.shown[0];
    return { kind: "advise", advice: res, spoken: top ? top.reason : "All caught up — no urgent financial risks detected." };
  }
  return null;
}

export function ensureAdvisorMemory(m?: AdvisorMemory): AdvisorMemory {
  return m ?? emptyMemory();
}
