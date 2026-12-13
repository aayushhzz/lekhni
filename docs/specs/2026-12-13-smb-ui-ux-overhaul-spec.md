# Lekhni SMB Pivot — UI/UX Specification

**Date:** 2026-12-13  
**Anchor Persona:** Small B2B Trader / Wholesaler (*Mehta Electricals & Hardware Supply*)  
**Generalizable Presets:** `trader` (B2B Trader/Wholesaler), `service` (Service/Contractor), `retail` (Retail/Kirana)

---

## 1. Design Principles
1. **Intelligence First, Counter Second:** On first open, the business owner sees *what needs attention today* (Morning Briefing, Cash-Shortage Radar, Top 3 AI Recommendations) right next to the Voice/Text command bar—not an empty chat box.
2. **Zero Silent Writes (L3):** AI cards and voice commands *propose* actions (`Draft Reminder`, `Ask AI`, `Confirm Sale`). Money entries and reminder shares always require an explicit human tap.
3. **Explainable Math Everywhere:** Every health pill, shortage alert, and AI suggestion shows the exact ₹ figures behind it (no opaque 0–100 scores).
4. **Persona Agnostic Core:** Zero kirana-only copy in shared headers, navigation, or onboarding; terminology adapts cleanly across *Clients / Accounts*, *Invoices / Bills*, *Payables*, and *Catalog*.

---

## 2. Information Architecture & Navigation
| Route | Primary Purpose | Key Components |
|---|---|---|
| `home` | **Financial Command Center** | Persona Switcher Bar · Voice/Text Bar + Quick Chips · Today's KPI · Morning Briefing (`K19`) · Cash-Shortage Radar (`K22`) · AI Financial Advisor (`K23`) · Top Receivables |
| `talk` | **Focused Voice & Q&A** | Full-height Voice Orb · Live Transcript · K20 Account Q&A + K05 Transaction Confirmation |
| `khata` | **Accounts (Receivables)** | Search · Filter chips (`All`, `Due`, `Advance`, `Today`) · Client list with days-since-payment |
| `customer` | **Client Account Detail** | Balance badge · `Take Payment` / `Make Bill` · Phone + DPDP Consent · Append-only Ledger History + Reversal |
| `bills` / `bill` | **GST Invoices** | Gapless FY Bill List · CGST/SGST breakdown · UPI QR · PDF Export · WhatsApp Share · Cancel/Reverse |
| `today` | **Daily Summary** | Cash Sales, Credit Sales, Collections, Net Sales, Today's Bills, Ledger Proof of Integrity |
| `setup` | **Business Profile & Catalog** | Business Type Preset · GSTIN/State/UPI · Item Catalog + CSV/JSON Import · Language & Voice Test |

---

## 3. Core UI/UX Flows & Changes

### A. 1-Click Persona Switcher & Onboarding
- **Top Persona Bar (`home`):** Pill group (`Trader` | `Service` | `Retail`) with `aria-pressed` state. Clicking switches the active demo dataset, item catalog, and quick-prompt chips immediately so stakeholders can see the same engine across three distinct Indian SMB verticals.
- **Onboarding Wizard (`setup` when uninitialized):**
  - **Step 1 (Business Identity):** Select business type (`B2B Trader`, `Service / Contractor`, `Retail Shop`) → pre-fills placeholder name & starter catalog options; 1-click **"Open Full Demo"** loads the selected preset.
  - **Step 2 (Catalog & Tax):** Upload CSV/JSON or load the preset's starter catalog (with GST % & HSN for B2B/Service, MRP-only for Retail).
  - **Step 3 (Language & Local Voice):** Pick `English`, `Hinglish`, or `हिन्दी` and test **Kokoro-82M** local neural voice output.

### B. Morning Briefing & 3 Health Signals (`K19`)
- **Card Header:** `Morning Briefing (YYYY-MM-DD)` + `Listen` button (triggers local Kokoro-82M TTS playback).
- **3-Column Metric Strip:** `Yesterday Sales` | `Cash Collected` | `Total Receivables` (due-highlighted).
- **Health Pill Row:**
  - `Collections (7d): XX%` (`ok` ≥ 80%, `watch` 50–79%, `act` < 50%)
  - `Overdue share: XX%` (`ok` ≤ 20%, `watch` 21–40%, `act` > 40%)
  - `Top client share: XX%` (`ok` ≤ 30%, `watch` 31–50%, `act` > 50%)

### C. Cash-Shortage Radar (`K22`)
- **Header:** `Cash-Shortage Radar` + `Cash: ₹XX,XXX` chip + `+ Payable` toggle.
- **Alert Banner (when `need > have`):**
  - Red (`act`, due ≤ 3 days) or Amber (`watch`, due 4–14 days) card showing `Cash Shortfall: ₹XX,XXX` and `Due YYYY-MM-DD`.
  - Arithmetic line: `Need ₹50,000 · Cash ₹15,000 + Promised ₹0 = ₹15,000`.
  - Actionable cover line: `Collect from: Patel Contractors (₹42,000)`.
- **Open Payables List:** Each commitment shows label, due date, amount, and a `Paid` button (appends a `paid` status event—never deletes).
- **Inline Controls:** Compact `Update Cash (₹)` input and collapsible `+ Payable` form (`label`, `amount`, `dueDate`).

### D. AI Financial Advisor (`K23`)
- **Trust Badge:** Shows `AI · deepseek-r1:8b` when local reasoning model is active, `Reasoning…` while thinking, or `Verified Rules` when running offline/fallback.
- **Max 3 Cards:** Each card shows category tag (`remind`, `ask`, `collect phone`, `info`, `review item`, `add commitment`), 1-line verified reason, primary CTA button, and `×` dismiss button.
- **1-Tap Actions:**
  - `Draft Reminder →` opens the **Payment Reminder Draft** card with pre-filled WhatsApp message, UPI payment link, `Open WhatsApp →`, `Copy Message`, and `Client promised to pay by [date]` form. Saving a promise immediately updates the Cash-Shortage Radar's `Promised` figure.
  - `Ask AI →` runs the grounded question through `K20` (`src/ask/`) in the command bar.
  - `Add Phone →` navigates directly to the client's account to record phone + DPDP consent.
  - `Review Catalog →` opens Setup to fill missing GST rates.

---

## 4. Visual & Accessibility Standards
- **Color & Contrast:** Uses existing Editorial Counter tokens (`--surface`, `--surface-alt`, `--ink`, `--muted`, `--accent`, `--line`, `--due`); semantic pill borders/text meet WCAG AA contrast.
- **Zero Emoji Clutter:** Crisp inline SVGs and typographic status badges only.
- **Responsive Layout:** 2-column `workspace-grid` on desktop (Voice/Command Stage left, Financial Intelligence + KPIs right); single-column stack on mobile (< 860px) with 44px+ touch targets.
