// Pure HTML renderer for the CA & Tax Accountant Dashboard (Net GST/ITC, Purchases, CA Agent Chat, CA Export Pack).
import { analyzeAsCa, type CaChatTurn, type CaSnapshot } from "../advisor/caAgent";
import { formatINR } from "../domain/money";
import type { Lang } from "../engine/types";
import type { PurchaseBill } from "../purchases/purchases";
import type { ReconciliationSummary } from "../reconcile/reconcile";
import type { InboxItem } from "../inbox/inbox";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const money = (p: number) => formatINR(p, { alwaysPaise: true });

export interface CaDashboardRenderOpts {
  snapshot: CaSnapshot;
  purchases: PurchaseBill[];
  reconciliation: ReconciliationSummary | null;
  inboxItems: InboxItem[];
  chatHistory: CaChatTurn[];
  chatBusy: boolean;
  purchaseFormOpen: boolean;
  lang: Lang;
}

export function caDashboardHtml(opts: CaDashboardRenderOpts): string {
  const { snapshot, purchases, reconciliation, inboxItems, chatHistory, chatBusy, purchaseFormOpen, lang } = opts;
  const insights = analyzeAsCa(snapshot, lang);
  const { gst, receivables, payables, cash } = snapshot;
  const oldOverdue = receivables.aging.days61to90 + receivables.aging.days90Plus;

  const kpiHtml = `<section class="ca-kpis" aria-label="CA financial overview">
    <div class="ca-kpi">
      <div class="ca-kpi-label">Output GST (Sales)</div>
      <div class="ca-kpi-val">${esc(money(gst.outputTaxPaise))}</div>
      <div class="ca-kpi-sub">${gst.issuedBillCount} bills · ${esc(money(gst.outputTaxablePaise))} taxable</div>
    </div>
    <div class="ca-kpi">
      <div class="ca-kpi-label">Eligible ITC (Purchases)</div>
      <div class="ca-kpi-val tone-good">${esc(money(gst.eligibleItcPaise))}</div>
      <div class="ca-kpi-sub">${gst.blockedItcPaise > 0 ? `${esc(money(gst.blockedItcPaise))} blocked` : "All ITC valid"}</div>
    </div>
    <div class="ca-kpi">
      <div class="ca-kpi-label">${gst.itcCarryForwardPaise > 0 ? "ITC Credit Buffer" : "Net GST Payable"}</div>
      <div class="ca-kpi-val ${gst.netGstPayablePaise > 0 ? "tone-warn" : "tone-good"}">${esc(money(gst.itcCarryForwardPaise > 0 ? gst.itcCarryForwardPaise : gst.netGstPayablePaise))}</div>
      <div class="ca-kpi-sub">Regime: ${esc(gst.regime)}</div>
    </div>
    <div class="ca-kpi">
      <div class="ca-kpi-label">Receivables &amp; Aging</div>
      <div class="ca-kpi-val">${esc(money(receivables.totalDuePaise))}</div>
      <div class="ca-kpi-sub">${oldOverdue > 0 ? `${esc(money(oldOverdue))} &gt;60d` : `${receivables.debtorCount} customers`}</div>
    </div>
    <div class="ca-kpi">
      <div class="ca-kpi-label">7-Day Cash vs Payables</div>
      <div class="ca-kpi-val ${cash.projected7DayGapPaise > 0 ? "tone-crit" : ""}">${cash.cashOnHandPaise !== null ? esc(money(cash.cashOnHandPaise)) : "Not set"}</div>
      <div class="ca-kpi-sub">${esc(money(payables.due7DaysPaise))} due in 7d</div>
    </div>
  </section>`;

  const insightsHtml = `<section class="card ca-insights" aria-label="CA proactive advice">
    <div class="ca-sec-head">
      <div>
        <h2 class="ca-sec-title">What Your CA Would Tell You Today</h2>
        <p class="ca-sec-sub">Live audit of GST, ITC leaks, cash runway, credit risk, and stock</p>
      </div>
      <button type="button" class="mini" data-act="ca-speak-brief">🔊 Speak Briefing</button>
    </div>
    <div class="ca-insight-list">
      ${insights.map((ins) => `
        <div class="ca-insight sev-${ins.severity}">
          <div class="ca-insight-top">
            <span class="ca-cat">${esc(ins.category.toUpperCase())}</span>
            <strong>${esc(ins.title)}</strong>
          </div>
          <p class="ca-insight-detail">${esc(ins.detail)}</p>
          <p class="ca-insight-hint">→ ${esc(ins.actionHint)}</p>
        </div>
      `).join("")}
    </div>
  </section>`;

  const quickChips = [
    "What is my current state?",
    "What came into my inbox and what was reconciled?",
    "Who should I follow up with today?",
    "How much GST do I owe and why?",
    "What is my bank & UPI risk?",
    "What should I fix before sending to my CA?",
  ];

  const chatHtml = `<section class="card ca-chat" aria-label="Chat with CA Agent">
    <div class="ca-sec-head">
      <div>
        <h2 class="ca-sec-title">Ask Your CA &amp; Tax Agent</h2>
        <p class="ca-sec-sub">Reasons over your live ledger, GST/ITC, aging, and payables (local AI when available, deterministic CA reasoner offline)</p>
      </div>
    </div>
    <div class="ca-chips">
      ${quickChips.map((q) => `<button type="button" class="ca-chip" data-act="ca-quick" data-q="${esc(q)}">${esc(q)}</button>`).join("")}
    </div>
    <div class="ca-chat-log" id="ca-chat-log">
      ${chatHistory.length === 0
        ? `<div class="ca-chat-empty">Ask anything about your GST, ITC, overdue customers, cash runway, or month-end CA readiness.</div>`
        : chatHistory.map((t) => `
          <div class="ca-turn ca-turn-${t.role}">
            <div class="ca-turn-head">
              <span>${t.role === "user" ? "You" : "Lekhni CA Agent"}</span>
              ${t.mode ? `<span class="ca-mode-pill">${t.mode === "llm" ? "DeepSeek Reasoner" : "CA Reasoner"}</span>` : ""}
              ${t.role === "assistant" ? `<button type="button" class="mini" data-act="ca-speak-turn" data-text="${esc(t.text)}">🔊</button>` : ""}
            </div>
            ${t.reasoning && t.reasoning.length > 0 ? `
              <details class="ca-reasoning">
                <summary>Reasoning (${t.reasoning.length} steps)</summary>
                <ul>${t.reasoning.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
              </details>` : ""}
            <div class="ca-turn-body">${esc(t.text).replace(/\n/g, "<br>")}</div>
          </div>
        `).join("")}
      ${chatBusy ? `<div class="ca-turn ca-turn-assistant"><div class="ca-turn-body">Thinking through your books…</div></div>` : ""}
    </div>
    <form class="ca-chat-form" data-act="ca-chat-form">
      <button type="button" class="mini" data-act="mic" title="Speak to CA Agent">🎤</button>
      <input id="ca-chat-input" type="text" placeholder="Ask your CA agent by voice or text..." autocomplete="off" ${chatBusy ? "disabled" : ""}>
      <button class="primary" type="submit" ${chatBusy ? "disabled" : ""}>Ask CA</button>
    </form>
  </section>`;

  const purchaseFormHtml = purchaseFormOpen ? `
    <form class="ca-pur-form" data-act="add-purchase-form">
      <div class="ca-pur-grid">
        <label>Supplier Name <input id="pur-supplier" type="text" required placeholder="e.g. Havells Distributor"></label>
        <label>Supplier GSTIN (for ITC) <input id="pur-gstin" type="text" maxlength="15" placeholder="27AABCU9603R1ZM"></label>
        <label>Invoice No <input id="pur-inv" type="text" required placeholder="INV-101"></label>
        <label>Invoice Date <input id="pur-date" type="date" required value="${esc(snapshot.nowIso.slice(0, 10))}"></label>
        <label>Category
          <select id="pur-cat">
            <option value="stock">Stock / Goods</option>
            <option value="expense">Expense (Freight / Rent / Services)</option>
            <option value="asset">Asset / Equipment</option>
          </select>
        </label>
        <label>Item / Description <input id="pur-item" type="text" required placeholder="Copper Cable"></label>
        <label>Qty (for Stock) <input id="pur-qty" type="number" step="1" min="1" value="1"></label>
        <label>Taxable Amount (₹) <input id="pur-taxable" type="number" step="0.01" min="1" required placeholder="10000"></label>
        <label>GST Rate (%)
          <select id="pur-rate">
            <option value="18">18%</option>
            <option value="12">12%</option>
            <option value="5">5%</option>
            <option value="28">28%</option>
            <option value="0">0% (Exempt)</option>
          </select>
        </label>
      </div>
      <div class="ca-pur-actions">
        <button type="submit" class="primary">Save Purchase Bill</button>
        <button type="button" data-act="toggle-pur-form">Cancel</button>
      </div>
    </form>
  ` : "";

  const activePurchases = purchases.filter((p) => p.status === "recorded");
  const purchasesHtml = `<section class="card ca-purchases" aria-label="Purchase bills and ITC">
    <div class="ca-sec-head">
      <div>
        <h2 class="ca-sec-title">Purchase Bills &amp; Input Tax Credit (ITC)</h2>
        <p class="ca-sec-sub">${activePurchases.length} recorded · Eligible ITC ${esc(money(gst.eligibleItcPaise))}${gst.blockedItcPaise > 0 ? ` · ${esc(money(gst.blockedItcPaise))} blocked` : ""}</p>
      </div>
      <button type="button" class="primary" data-act="toggle-pur-form">${purchaseFormOpen ? "Close Form" : "+ Add Purchase"}</button>
    </div>
    ${purchaseFormHtml}
    ${activePurchases.length === 0
      ? `<p class="ca-empty">No purchase bills recorded yet. Add supplier bills to claim Input Tax Credit against your Output GST.</p>`
      : `<div class="ca-pur-list">
          ${activePurchases.slice().reverse().map((p) => `
            <div class="ca-pur-row">
              <div>
                <strong>${esc(p.supplierName)}</strong> <span class="ca-muted">· ${esc(p.invoiceNumber)} · ${esc(p.invoiceDate)}</span>
                <div class="ca-pur-meta">
                  <span>${esc(p.category.toUpperCase())}</span>
                  <span>GSTIN: ${p.supplierGstin ? esc(p.supplierGstin) : `<strong class="tone-crit">MISSING (ITC blocked)</strong>`}</span>
                </div>
              </div>
              <div class="ca-pur-right">
                <div><strong>${esc(money(p.totalPaise))}</strong> <span class="ca-muted">(Tax ${esc(money(p.totalTaxPaise))})</span></div>
                <div class="ca-pur-btns">
                  <span class="ca-itc-badge ${p.itcEligible ? "ok" : "blocked"}">${p.itcEligible ? "ITC Eligible" : "ITC Blocked"}</span>
                  ${!p.itcEligible && p.totalTaxPaise > 0 ? `<button type="button" class="mini" data-act="set-pur-gstin" data-id="${esc(p.id)}">Add GSTIN</button>` : ""}
                </div>
              </div>
            </div>
          `).join("")}
        </div>`}
  </section>`;

  const reconcileHtml = `<section class="card ca-reconcile" aria-label="Bank and UPI statement reconciliation">
    <div class="ca-sec-head">
      <div>
        <h2 class="ca-sec-title">Bank &amp; UPI Statement Auto-Reconciler</h2>
        <p class="ca-sec-sub">Upload bank CSV or paste UPI/SMS alerts to auto-match customer payments &amp; flag risks</p>
      </div>
      <div class="ca-pur-btns">
        <button type="button" class="mini" data-act="rec-sample">Load Sample</button>
        ${reconciliation ? `<button type="button" class="mini" data-act="rec-speak">🔊 Speak Risks</button>` : ""}
      </div>
    </div>
    <form class="ca-rec-form" data-act="rec-paste-form">
      <div class="ca-rec-inputs">
        <label class="ca-file-btn">Upload Bank CSV <input id="rec-csv-file" type="file" accept=".csv,.txt"></label>
        <span class="ca-muted">or paste UPI / Bank SMS lines below:</span>
      </div>
      <textarea id="rec-sms-text" rows="3" placeholder="e.g. Credited Rs.5,000 via UPI/432198765432/Ramesh Builders on 12-12-2026"></textarea>
      <div class="ca-pur-actions">
        <button type="submit" class="primary">Auto-Match Statement</button>
        ${reconciliation && reconciliation.items.some((i) => !i.confirmed && i.matchedCustomerId && i.txn.direction === "credit" && i.status !== "duplicate")
          ? `<button type="button" class="primary" data-act="rec-confirm-all">Confirm Matched Payments</button>`
          : ""}
      </div>
    </form>
    ${reconciliation ? `
      <div class="ca-rec-summary">
        <span>Matched: <strong>${reconciliation.exactCount}</strong></span>
        <span>Review: <strong>${reconciliation.reviewCount}</strong></span>
        <span>Unmatched: <strong>${reconciliation.unmatchedCount}</strong></span>
        <span>Duplicates skipped: <strong>${reconciliation.duplicateCount}</strong></span>
      </div>
      ${reconciliation.risks.length > 0 ? `<div class="ca-rec-risks">${reconciliation.risks.map((r) => `<div>⚠ ${esc(r)}</div>`).join("")}</div>` : ""}
      <div class="ca-pur-list">
        ${reconciliation.items.map((it, idx) => `
          <div class="ca-pur-row">
            <div>
              <strong>${it.txn.direction === "credit" ? "+" : "−"}${esc(money(it.txn.amountPaise))}</strong>
              <span class="ca-muted">· ${esc(it.txn.date)}${it.txn.utr ? ` · UTR ${esc(it.txn.utr)}` : ""}</span>
              <div class="ca-pur-meta"><span>${esc(it.reason)}</span></div>
            </div>
            <div class="ca-pur-right">
              <span class="ca-itc-badge ${it.confirmed || it.status === "exact_match" ? "ok" : "blocked"}">${it.confirmed ? "Posted" : it.status.replace("_", " ")}</span>
              ${!it.confirmed && it.matchedCustomerId && it.txn.direction === "credit" && it.status !== "duplicate"
                ? `<button type="button" class="mini" data-act="rec-confirm-one" data-idx="${idx}">Post Payment</button>`
                : ""}
            </div>
          </div>
        `).join("")}
      </div>
    ` : ""}
  </section>`;

  const stockRows = snapshot.stock?.rows ?? [];
  const stockHtml = `<section class="card ca-stock" aria-label="Live stock and inventory">
    <div class="ca-sec-head">
      <div>
        <h2 class="ca-sec-title">Live Stock &amp; Automatic Deduction</h2>
        <p class="ca-sec-sub">Auto-deducts on issued sales bills and increments on stock purchases (${snapshot.stock?.lowStockCount ?? 0} low, ${snapshot.stock?.outOfStockCount ?? 0} out)</p>
      </div>
    </div>
    ${stockRows.length === 0
      ? `<p class="ca-empty">No items tracked yet.</p>`
      : `<div class="ca-stock-grid">
          ${stockRows.map((r) => `
            <div class="ca-stock-row">
              <div><strong>${esc(r.itemName)}</strong> <span class="ca-muted">(${esc(r.unit)})</span></div>
              <div class="ca-stock-nums">
                <span>+${r.purchasedQty} in · −${r.soldQty} sold</span>
                <span class="ca-itc-badge ${r.status === "ok" ? "ok" : "blocked"}">${r.availableQty} left</span>
              </div>
            </div>
          `).join("")}
        </div>`}
  </section>`;

  const exportHtml = `<section class="card ca-export" aria-label="CA Export Pack">
    <div class="ca-sec-head">
      <div>
        <h2 class="ca-sec-title">CA Export Pack (Month-End Handoff)</h2>
        <p class="ca-sec-sub">Clean, reconciled registers ready for your Chartered Accountant or Tally import</p>
      </div>
    </div>
    <div class="ca-export-grid">
      <button type="button" data-act="ca-export" data-kind="gstr1">GSTR-1 Sales Register (CSV)</button>
      <button type="button" data-act="ca-export" data-kind="purchase">Purchase &amp; ITC Register (CSV)</button>
      <button type="button" data-act="ca-export" data-kind="aging">Party Aging &amp; Limits (CSV)</button>
      <button type="button" data-act="ca-export" data-kind="summary">Net GST Summary (JSON)</button>
    </div>
  </section>`;

  const activeInbox = inboxItems.filter((i) => i.status !== "ignored");
  const inboxHtml = `<section class="card ca-inbox" aria-label="Universal Financial Inbox">
    <div class="ca-sec-head">
      <div>
        <h2 class="ca-sec-title">Universal Financial Inbox (Email &amp; WhatsApp)</h2>
        <p class="ca-sec-sub">Classifies incoming GST bills, invoices &amp; UPI alerts and reconciles them autonomously</p>
      </div>
      <div class="ca-pur-btns">
        <button type="button" class="mini" data-act="inbox-sync">🔄 Sync Live Inbox</button>
        <button type="button" class="mini" data-act="inbox-sample">Simulate Email + WhatsApp</button>
        ${activeInbox.length > 0 ? `<button type="button" class="mini" data-act="inbox-speak">🔊 Speak Inbox</button>` : ""}
      </div>
    </div>
    <form class="ca-rec-form" data-act="inbox-paste-form">
      <div class="ca-pur-grid">
        <label>Channel
          <select id="inb-channel">
            <option value="email">Email</option>
            <option value="whatsapp">WhatsApp</option>
          </select>
        </label>
        <label>Sender <input id="inb-sender" type="text" placeholder="e.g. Havells Billing"></label>
        <label>Subject <input id="inb-subject" type="text" placeholder="Tax Invoice HD-99"></label>
      </div>
      <textarea id="inb-body" rows="2" placeholder="Paste email body, GST bill text, or WhatsApp payment alert..."></textarea>
      <div class="ca-pur-actions">
        <button type="submit" class="primary">Classify &amp; Reconcile</button>
        ${activeInbox.some((i) => i.status === "auto_matched")
          ? `<button type="button" class="primary" data-act="inbox-post-all">Post Auto-Matched</button>`
          : ""}
      </div>
    </form>
    ${activeInbox.length > 0 ? `<div class="ca-pur-list">
      ${activeInbox.map((it) => `
        <div class="ca-pur-row">
          <div>
            <span class="ca-cat">${esc(it.channel.toUpperCase())}</span>
            <strong>${esc(it.category.replace(/_/g, " "))}</strong>
            <span class="ca-muted">· ${esc(it.sender)}</span>
            <div class="ca-pur-meta"><span>${esc(it.summary)}</span></div>
          </div>
          <div class="ca-pur-right">
            <span class="ca-itc-badge ${it.status === "auto_matched" || it.status === "posted" ? "ok" : "blocked"}">${esc(it.status.replace("_", " "))}</span>
          </div>
        </div>
      `).join("")}
    </div>` : ""}
  </section>`;

  const fp = snapshot.followupPlan;
  const followupHtml = `<section class="card ca-followup" aria-label="Client Follow-Up Agent">
    <div class="ca-sec-head">
      <div>
        <h2 class="ca-sec-title">Client Follow-Up Agent</h2>
        <p class="ca-sec-sub">${fp ? `${fp.tasks.length} due accounts (${fp.urgentCount} urgent) · ${esc(money(fp.totalRecoverablePaise))} recoverable` : "Prioritizes overdue & over-limit clients"}</p>
      </div>
      ${fp && fp.tasks.length > 0 ? `<button type="button" class="mini" data-act="followup-speak">🔊 Speak Follow-Ups</button>` : ""}
    </div>
    ${!fp || fp.tasks.length === 0
      ? `<p class="ca-empty">All customer khatas are settled. No follow-ups needed today.</p>`
      : `<div class="ca-pur-list">
          ${fp.tasks.slice(0, 5).map((t) => `
            <div class="ca-pur-row">
              <div>
                <span class="ca-cat">${esc(t.priority.toUpperCase())}</span>
                <strong>${esc(t.customerName)}</strong> <span class="ca-muted">· ${esc(money(t.balancePaise))}</span>
                <div class="ca-pur-meta"><span>${esc(t.reason)} · Tone: ${esc(t.tone.replace("_", " "))}</span></div>
              </div>
              <div class="ca-pur-btns">
                <button type="button" class="mini" data-act="followup-wa" data-msg="${esc(t.draftMessage)}">WhatsApp</button>
                ${t.recommendStatementPdf ? `<button type="button" class="mini" data-act="cust-statement-pdf" data-id="${esc(t.customerId)}">Statement PDF</button>` : ""}
              </div>
            </div>
          `).join("")}
        </div>`}
  </section>`;

  const gi = snapshot.gstIntel;
  const gstIntelHtml = gi ? `<section class="card ca-gst-intel" aria-label="GST Intelligence for CA">
    <div class="ca-sec-head">
      <div>
        <h2 class="ca-sec-title">GST Intelligence for CA (Readiness: ${gi.readinessScore}/100)</h2>
        <p class="ca-sec-sub">Rate-slab breakdown, HSN Table 12 summary, and CA audit checklist</p>
      </div>
      <span class="ca-itc-badge ${gi.readinessScore >= 80 ? "ok" : "blocked"}">${gi.readinessScore}/100</span>
    </div>
    <div class="ca-rec-summary">
      ${gi.byRate.map((r) => `<span><strong>${esc(r.rateLabel)}</strong>: Out ${esc(money(r.outputTaxPaise))} / ITC ${esc(money(r.inputItcPaise))}</span>`).join("")}
    </div>
    ${gi.hsnSummary.length > 0 ? `<div class="ca-pur-meta" style="margin-bottom:8px;">
      <span>HSN Summary: ${gi.hsnSummary.slice(0, 4).map((h) => `${esc(h.hsn)} (${esc(money(h.totalPaise))})`).join(" · ")}</span>
    </div>` : ""}
    <div class="ca-rec-risks">${gi.caNotes.map((n) => `<div>• ${esc(n)}</div>`).join("")}</div>
  </section>` : "";

  return `<div class="ca-dash">
    ${kpiHtml}
    ${insightsHtml}
    ${chatHtml}
    ${inboxHtml}
    ${followupHtml}
    ${gstIntelHtml}
    ${reconcileHtml}
    ${purchasesHtml}
    ${stockHtml}
    ${exportHtml}
  </div>`;
}
