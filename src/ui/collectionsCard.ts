// K21 §1 A2, §5, §7. The briefing's reminder list. Each message needs two owner taps: "Taiyaar karein" (approve) and
// "Bhejo" (share sheet). Nothing is sent by the app. Pure helpers take `now` from the caller.
import { applyPlan, planCollections, type CollectionsPlan } from "../collections/plan";
import { approveReminder, shareReminder, type ShareOutcome, type ShareInput } from "../collections/share";
import { closePaidClaims } from "../collections/autoClose";
import { next, project, type CollectionsState } from "../collections/state";
import { weeklyLine, weeklyReport } from "../collections/report";
import { formatINR } from "../domain/money";
import type { Actor } from "../auth/writes";
import type { CustomerRecord } from "../shop/shop";
import type { TextShareEnv } from "../share/textShare";
import type { Saved } from "./state";

type Rec = Pick<CustomerRecord, "id" | "name" | "phone" | "consent" | "deletedAt">;

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Customer records as the briefing sees them (same fallback as computeIntel). */
export function recordsOf(saved: Saved): Rec[] {
  const s = saved.session;
  if (!s) return [];
  if (saved.customerRecords && saved.customerRecords.length > 0) return saved.customerRecords;
  return s.customers.map((c) => ({ id: c.id, name: c.name, phone: null, consent: null, deletedAt: null }));
}

/** Records a paid_claimed reminder as closed once the ledger shows a payment after it. Null when nothing changed. */
export function autoCloseSaved(saved: Saved, nowIso: string): Saved | null {
  const s = saved.session;
  if (!s || !saved.reminders) return null;
  const closed = closePaidClaims(saved.reminders, s.ledger, nowIso);
  return closed === saved.reminders ? null : { ...saved, reminders: closed };
}

/** Owner's tap on "Taiyaar karein": queues the customer's reminder if needed, then approves it. Null if not eligible. */
export function prepareCollectionItem(actor: Actor, saved: Saved, customerId: string, nowIso: string): CollectionsState | null {
  const s = saved.session;
  if (!s) return null;
  const state = saved.reminders ?? { events: [] };
  const plan: CollectionsPlan = planCollections(s.ledger, recordsOf(saved), state, nowIso);
  const item = plan.queue.find((x) => x.customerId === customerId);
  if (!item) return null;
  const queued = applyPlan(state, { ...plan, queue: [item], more: 0, noPhone: [] }, nowIso);
  return approveReminder(actor, queued, item.reminderId, nowIso);
}

/** Owner's tap on "Bhejo": opens the phone's share sheet for an approved reminder. Null if it is not approved. */
export async function shareCollectionReminder(
  actor: Actor, saved: Saved, reminderId: string, nowIso: string, env: TextShareEnv,
): Promise<ShareOutcome | null> {
  const s = saved.session;
  const p = saved.profile;
  const state = saved.reminders ?? { events: [] };
  if (!s || !p || project(state).find((r) => r.id === reminderId)?.status !== "approved") return null;
  const input: ShareInput = {
    actor, state, reminderId, ledger: s.ledger, customers: recordsOf(saved), shopName: p.name,
    upiId: p.upiId, lang: s.lang, now: nowIso, env,
  };
  return shareReminder(input);
}

/** One line for the owner after a share attempt. Null for a cancelled share (quiet). */
export function shareNotice(result: ShareOutcome["result"]): { text: string; type: "info" | "error" } | null {
  switch (result) {
    case "shared": return { text: "Bheja gaya (share kiya).", type: "info" };
    case "copied":
    case "share_failed_copied": return { text: "Message copy ho gaya. WhatsApp mein paste karke bhejein.", type: "info" };
    case "copy_failed": return { text: "Share nahi ho paya. Message khud copy karein.", type: "error" };
    case "dropped": return { text: "Balance clear ya consent nahi hai, reminder band kiya.", type: "info" };
    case "cancelled": return null;
  }
}

/** The briefing card. Empty when there is nothing to remind today and nothing waiting to be sent. */
export function collectionsCardHtml(saved: Saved, nowIso: string, lang: "hi" | "hinglish" | "en"): string {
  const s = saved.session;
  if (!s) return "";
  const en = lang === "en";
  const state = saved.reminders ?? { events: [] };
  const recs = recordsOf(saved);
  const names = new Map(recs.map((c) => [c.id, c.name]));
  const plan = planCollections(s.ledger, recs, state, nowIso);
  const waiting = project(state).filter((r) => r.status === "approved");
  const report = weeklyLine(weeklyReport(state, s.ledger, nowIso), lang);

  const queueRows = plan.queue.map((it) => `<li class="commitment-row">
      <span><strong>${esc(names.get(it.customerId) ?? "")}</strong> · ${formatINR(it.balancePaise)}</span>
      <button type="button" class="mini-btn" data-act="collections-prepare" data-id="${esc(it.customerId)}">${en ? "Prepare" : "Taiyaar karein"}</button>
    </li>`).join("");
  const waitingRows = waiting.map((r) => `<li class="commitment-row">
      <span><strong>${esc(names.get(r.customerId) ?? "")}</strong> · ${en ? "ready to send" : "bhejne ke liye tayyar"}</span>
      <button type="button" class="mini-btn" data-act="collections-share" data-rem="${esc(r.id)}">${en ? "Send" : "Bhejo"}</button>
    </li>`).join("");
  const noPhoneRows = plan.noPhone.map((x) => `<li class="commitment-row">
      <span><strong>${esc(names.get(x.customerId) ?? "")}</strong> · ${formatINR(x.balancePaise)} · ${en ? "no phone" : "Phone nahi hai"}</span>
      <button type="button" class="mini-btn" data-act="customer" data-id="${esc(x.customerId)}">${en ? "Add phone" : "Phone add karein"}</button>
    </li>`).join("");

  const count = en
    ? `${plan.queue.length} customers to remind today`
    : `${plan.queue.length} logon ko yaad dilana hai`;
  const more = plan.more > 0 ? `<p class="empty-note">${en ? `${plan.more} more` : `aur ${plan.more} baaki`}</p>` : "";
  const body = queueRows || waitingRows || noPhoneRows
    ? `${queueRows ? `<ul class="commitment-list">${queueRows}</ul>` : ""}
       ${waitingRows ? `<ul class="commitment-list">${waitingRows}</ul>` : ""}
       ${more}`
    : `<p class="empty-note">${en ? "No reminders due today." : "Aaj koi reminder nahi hai."}</p>`;
  const phoneBlock = noPhoneRows
    ? `<p class="empty-note">${en ? "No phone with consent, so these are not queued:" : "Consent wala phone nahi, isliye ye queue mein nahi:"}</p>
       <ul class="commitment-list">${noPhoneRows}</ul>`
    : "";

  return `<div class="panel intel-card collections-card">
    <div class="panel-head"><h2>${en ? "Reminders" : "Yaad dilane ki list"}</h2></div>
    <p class="radar-ok"><strong>${esc(count)}</strong></p>
    ${body}
    ${phoneBlock}
    <p class="empty-note">${esc(report)}</p>
  </div>`;
}
