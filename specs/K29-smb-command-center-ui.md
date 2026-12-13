# K29 — Voice-First SMB Command Center UI

**Goal:** extend `K26`'s Single-Canvas Voice Stage (`main`) with voice-first SMB financial intelligence (`K19` Briefing, `K20` Ask, `K21` Collections, `K22` Cash-Shortage Radar, `K23` Business Advisor) so an SMB owner can run accounts, billing, cash-flow triage, and reminders primarily by voice, with a calm 1-card-at-a-time stage and quiet visual fallback.
**Depends on:** K19, K20, K21, K22, K23, K24, K25, K26, K27, K28. **Budget:** 4 h.

## 1. Voice-first interaction model (extending `K25` & `K26`)
- **Single-Canvas Home (`home`):** keeps `K26`'s centered **Living Voice Orb** (`#voice-orb`), slim topbar (`Khata · Bills · Today · ⚙`), persona switcher (`Trader · Service · Retail`), and collapsible `[⌨]` dock.
- **1-Line Intelligence Pulse:** a single calm status pill near the Orb summarizing the top risk (e.g., `⚠ ₹35,000 cash shortfall in 3d · 2 overdue — say "What should I do?"`). Tapping it or speaking opens the active Stage Card.
- **On-Demand Stage Cards (max 1 active below the Orb):**
  - `"Morning briefing"` / `"Aaj ka hisaab"` → **Kokoro-82M** speaks `K19` summary and shows the **Briefing Stage Card** (yesterday's sales, cash collected, receivables, 3 health pills).
  - `"Cash check"` / `"Koi dikkat hai?"` → speaks `K22` Cash-Shortage Radar and shows the **Radar Stage Card** (shortfall math + overdue clients who cover it + inline `Update Cash` / `+ Payable`).
  - `"What should I do?"` / `"Suggestions"` → `deepseek-r1:8b` (`K23`) speaks the top verified recommendation and shows the **Advisor Stage Card** with voice/tap **`✓ Yes` / `✕ No`** confirmation.
  - `"Remind <client>"` → prepares `K21` WhatsApp/UPI draft and shows the single **`Open WhatsApp →`** tap hand-off + `Save Promise` date picker.
  - Open ledger questions → route to `K20` `ask()` (`src/ask/ask.ts`) and speak the exact grounded answer.

## 2. Pure state & no-silent-write invariants
- `Saved` persists `businessType`, `commitments`, `cashOnHand`, `reminders`, `dismissedAlertIds`, and `advisorMemory`.
- `computeIntel(saved, nowIso)` is pure (no DOM, no `Date.now()`, no `fetch`).
- **C1 (No silent writes):** voice commands and advisor cards never mutate the ledger or send a WhatsApp message without explicit user confirmation (`L3`).
- **C2 (Promise loop):** recording a client's promised payment date appends a `promise` event to `reminders` and immediately updates the Cash-Shortage Radar.

## 3. Checks
- Unit tests (`src/ui/intelligence.test.ts`): `computeIntel` returns non-null briefing/alerts/suggestions for all 3 presets; `prepareReminderDraft` produces valid `wa.me` + UPI text only for consented overdue clients.
- Voice phrase tests (`src/ui/commandCenter.test.ts`): `briefing`, `cash_check`, `advise` phrases resolve through `matchVoiceIntel`; `Remind <client>` resolves one unambiguous client and opens a draft only for an overdue client. Placed in the UI layer, not `src/voice/commands.test.ts`, because these phrases route through `matchVoiceIntel`, not the K25 registry.
- Pulse tests (`src/ui/commandCenter.test.ts`): the one-line pulse under the Orb is built from the top verified alert for all 3 presets, shows an all-clear with no alerts, escapes its text, and its tap phrase routes to intelligence.
- Type-check & bundle: `npx tsc --noEmit` and `npm run build` pass with 0 errors.
- Evals & unit suite: `npm test` and `npm run eval` pass.
