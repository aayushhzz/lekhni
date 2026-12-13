# K27 — Voice-first SMB presets and generalised onboarding

**Goal:** pivot Lekhni from a kirana-only tool to a horizontal, **voice-first** Indian SMB accounts, GST billing, and financial intelligence platform—anchored on a hands-busy B2B Trader / Wholesaler persona and proved generalisable via three switchable business presets (`trader`, `service`, `retail`).
**Depends on:** K02, K03, K08, K10, K24, K25, K26. **Budget:** 3 h.

## 1. Voice-first persona framing & business presets (`src/ui/presets.ts`)
- **Why voice-first for Indian SMBs:**
  - *B2B Trader / Wholesaler* (`trader`, anchor — *Mehta Electricals & Hardware*): owner dispatches goods from the godown or takes phone orders while hands are busy; speaking *"Patel Contractors ko 5 packet wire udhaar"* takes 3 seconds vs 45 seconds of ERP dropdowns, and hearing a 15-second spoken morning briefing + cash-shortage alert before opening beats reading 4 tables.
  - *Service / Contractor* (`service` — *Apex Print & Signage Studio*): owner logs job/milestone bills and vendor payouts on-site by voice between client visits.
  - *Retail / Kirana* (`retail` — *Sharma Kirana & General Store*): fast counter billing and khata entries while serving walk-in customers.
- `BusinessType = "trader" | "service" | "retail"`.
- `BUSINESS_PRESETS` defines three complete, self-contained presets (`trader`, `service`, `retail`).
- Each preset supplies: `shop`, `profile`, `items`, and voice-first `quickPrompts` (both transaction commands and intelligence questions like *"What should I do?"* / *"Cash check"*) keyed by `hi | hinglish | en`.

## 2. Invariant-checked demo workspaces (`src/ui/demoData.ts`)
- `buildDemoSaved(lang, todayIso, businessType)` seeds multi-week ledger activity (overdue balances > 30 days, yesterday's sales & collections, today's activity, one client without phone consent, open supplier commitments, and cash on hand).
- **D1:** Every bill line is computed via `computeLine` (`src/domain/tax.ts`) and `perUnitBase` (`src/domain/units.ts`), and `totalPaise` equals the exact sum of `linePaise`.
- **D2:** Every ledger entry and bill passes `checkLedger`, `checkBills`, and `checkBillNumbers` (`src/ledger/invariants.ts`).

## 3. Onboarding and labels (`src/ui/app.ts`, `src/ui/labels.ts`)
- Onboarding Step 1 renders the 3-preset switcher (`trader`, `service`, `retail`) alongside business name input.
- `load-starter` loads `BUSINESS_PRESETS[businessType].items` so starter catalogs match the chosen SMB vertical.
- Shared UI labels avoid kirana-only phrasing in `en`, `hinglish`, and `hi`, keeping full key parity.

## 4. Checks
- Preset invariant tests (`src/ui/intelligence.test.ts`): `buildDemoSaved` for each of `trader`, `service`, and `retail` passes `checkLedger`, `checkBills`, and `checkBillNumbers` with zero violations.
- Intelligence trigger tests: each preset produces non-zero `totalOutstandingPaise`, at least one `cash_shortage` alert, and at least one `overdue` alert.
- Label parity test (`src/ui/ui.test.ts`): every key in `LABELS` exists in `hi`, `hinglish`, and `en`.
- `npm test` and `npm run build` pass.

## Build notes (K27 implementation)
- Preset item seeds (tax rate, HSN, demo price) live in `src/config/presetSeeds.ts` with `verifiedOn: null`. They are illustrative demo values, not verified rates; `src/ui/presets.ts` copies them. CLAUDE.md rule 5.
- Onboarding step 1 shows the three preset cards (`onb-preset`) above the business name. The starter catalog (step 2) and the saved business type (first save) follow the chosen card. Logic: `src/onboarding/presetChoice.ts`.
- Demo workspaces in `src/ui/demoData.ts` keep their own invented ledger amounts and customers as test fixtures; they are not presets and are not reviewed values.
