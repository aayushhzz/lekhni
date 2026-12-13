# Lekhni — Voice-Native Stage & Minimal UI/UX Design

**Date:** 2026-12-13  
**Status:** Draft (pending approval)  
**Refines:** [specs/K18-voice-native-ui.md](../../specs/K18-voice-native-ui.md) and [specs/K14-design-and-voice-ux.md](../../specs/K14-design-and-voice-ux.md)  
**Locked rules preserved:** L1–L8 in [docs/DECISIONS.md](../DECISIONS.md) and hard rules 1–9 in [CLAUDE.md](../../CLAUDE.md)

---

## 1. Intent & Why

Lekhni is a voice-first khata (credit ledger) and GST-ready billing app for Indian kirana shops (Hindi, Hinglish, English). Today, voice works as a secondary feature bolted onto a multi-screen, button-heavy UI: there is both a Voice Orb *and* a separate bottom Agent Bar, 4 home nav tiles, 4 mini-pills under the orb, a separate Talk view vs. Home view, and traditional action buttons across every screen.

We want Lekhni to be **truly voice-native**:
- **Always voice-first for all work:** One tap starts a continuous counter session where the shopkeeper can record sales/credit/payments, open customer ledgers, check daily totals, view/share bills, and change settings purely by speaking.
- **Effortless for non-technical shopkeepers:** Zero menus to hunt through, plain vernacular copy that matches what the app speaks aloud, huge clear confirmation cards, and 2–3 disappearing "try saying…" chips for discoverability.
- **Minimal-button simplicity for technical users:** No dashboard clutter, no duplicate bars, keyboard shortcuts (`/` or `Cmd+K`) to type at any time, and fast deterministic local commands.
- **Reliable non-voice fallback:** In noisy shops or when browsing silently, anyone can still navigate accounts (`Khata`), `Bills`, `Today`, and `Shop` (setup/settings) and perform every core action by tap or typing without speaking.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
1. **Single-Canvas Voice Stage:** Replace the split Home + Talk + duplicate Agent Bar with one calm, unified Voice Stage as the default screen.
2. **Continuous Counter Voice Session (`src/voice/session.ts`):** Implement K18's pure voice session state machine with half-duplex TTS isolation, instant barge-in ("ruko" / "bas"), safe spoken confirmation ("haan" only after read-back finishes), and 60 s idle close.
3. **Full Voice Command Coverage (`src/voice/commands.ts`):** Replace ad-hoc `voiceNav.ts` routing with a unified command registry covering navigation, customer opening, numbered list selection ("pehla kholo"), filters, bills, settings, and help ("kya bol sakta hoon"), enforced by a `data-act` coverage test.
4. **Visual-on-Demand Cards:** Keep the Voice Stage stark and calm when idle; summon focused cards (Pending Read-Back Card, Customer Snapshot, Bill Preview, Today Summary) onto the stage when spoken or requested.
5. **Quiet Non-Voice Navigation Fallback:** Provide a clean, low-chrome 3-item browse strip (`Khata · Bills · Today`) + settings gear (`⚙`) and a tap-to-type keyboard toggle (`[⌨]`) so accounts, bills, and setup are always 1 tap away without voice.
6. **Persistent Mini-Orb on Browsed Views:** When browsing Khata, Customer, Bills, Bill, Today, or Setup, show a compact floating mini-orb in the thumb zone so voice commands remain 1 tap away everywhere.

### Non-Goals
- Always-on wake word / background microphone listening (battery, privacy, and browser limits; out of scope per K18 §10).
- Auto-confirming money writes without read-back (violates locked rule L3).
- Replacing the underlying domain, ledger, parser, or conversation engine (`src/domain`, `src/ledger`, `src/parser`, `src/engine` stay pure and unchanged in contract).
- Adding a frontend framework (React/Vue/Tailwind); the app stays lightweight vanilla TypeScript + CSS (`src/ui/app.ts`, `src/ui/style.css`).

### Anti-Goals (what would make this a failure even if it technically works)
- **Button creep / dashboard look:** Showing KPI tiles, nav cards, mini-pill rows, and a separate bottom bar simultaneously on the Voice Stage.
- **Trapping non-voice users:** Making it hard to view customer ledgers, bills, or settings without using the microphone.
- **Accidental money writes:** Letting TTS echo or mid-sentence speech ("haan lekin...") confirm a ledger write.
- **Broken Hindi/Hinglish legibility:** Body text below 18 px or cramped Devanagari rendering on 360 px mobile screens.

---

## 3. Approaches Considered

### Approach A: Pure Voice Stage + Quiet Browse Pills & Slide-Over Sheets *(Selected)*
- **What it is:** One calm Voice Stage centered on the living Voice Orb, live caption, and on-demand Active/Read-Back Card. A quiet, low-contrast browse strip (`Khata · Bills · Today`) + `⚙` sits unobtrusively at the top for 1-tap non-voice navigation into full views (with a compact floating mini-orb inside browsed views). Bottom area holds only 2–3 disappearing "try saying…" chips and a single `[⌨]` button to expand the inline text input.
- **Trade-offs:** Maximum calm, minimal buttons, and true voice-native feel for both non-technical and technical users; trades away always-visible KPI tiles on the idle home screen (user asks *"aaj ka total"* or taps `Today` instead).

### Approach B: Voice Stage + Glanceable Summary Strip
- **What it is:** Same unified Voice Stage + K18 voice engine, plus a persistent bottom/side summary card showing *Today's Total* and *Top 3 Udhaar* on the idle screen.
- **Trade-offs:** Instant glanceability of daily numbers without tapping or speaking, but makes the idle screen noticeably busier and closer to a traditional dashboard.

**Why Approach A was chosen:** The user selected Approach A specifically to achieve a minimal-button, voice-native experience while keeping a clean non-voice fallback to navigate accounts and bills.

---

## 4. Detailed UI/UX Design (Approach A)

### 4.1 Visual System
Keep Lekhni's existing **Editorial Counter** tokens in `src/ui/style.css`:
- Warm archival paper (`#f6f4ee`) / obsidian dark (`#0b0d0b`), emerald-pine primary (`#0d5b43` / `#45b68a`), terracotta due (`#b84a27`), cobalt advance (`#1b4d89`).
- Typography: `Instrument Serif` (display/shop name), `Plus Jakarta Sans` + `Noto Sans Devanagari` (body ≥ 18 px), `JetBrains Mono` (tabular money figures).
- Colour is never the sole indicator of debt/advance; every orb state has both visual motion and a plain-language text label (`aria-live="polite"`). Reduced motion (`prefers-reduced-motion: reduce`) turns breathing/waveforms into static clean rings/bars.

### 4.2 Mobile (360 × 780) & Desktop (1280 × 800) Layout
- **Top Chrome (slim, single calm header):**
  - Left: Brand mark (`ले`) + Shop name (tapping returns to Voice Stage).
  - Right: Compact language pill (`हिं / Hi / En`) + Settings gear (`⚙` → Setup/Voice/Theme/Data).
  - Immediately below header (quiet hairline strip): `Khata  ·  Bills  ·  Today` — 3 subtle text tabs (no heavy card boxes) with active underline when browsing that section. On Desktop (`≥ 960px`), this remains a clean centered top pill strip (no heavy left sidebar rail cluttering the canvas).
- **Center Canvas — The Voice Stage (default view `home`):**
  - **Living Voice Orb** (≥ 84 px diameter on mobile, ≥ 96 px on desktop):
    - `idle`: calm emerald ring with mic icon + subtle prompt (*"Bolne ke liye dabayein"* / *"Tap to speak"*).
    - `listening`: gentle breathing outer halo + live mic indicator (`Sun raha hoon` / `Listening`, ≥ 16 px).
    - `hearing`: responsive level ring reacting to mic energy; shows live interim transcript dimmed beneath when the active STT provider emits interim results (e.g., Web Speech), or `"Sun raha hoon…"` with live level ring when using batch local Whisper (`LocalStt`).
    - `understanding`: subtle shimmer pulse + recognized transcript + plain **"Understood as"** line (e.g. `Sharma ji — ₹200 udhaar`) so mishears are caught early.
    - `speaking`: smooth acoustic pulse synced to TTS + single inline **Stop** pill (`Ruko`) for instant 1-tap barge-in (tapping the Orb also interrupts TTS immediately).
    - `error`: steady terracotta ring + plain-language recovery (*"Samajh nahi aaya. Dobara bolein, ya likhein."*) with the last heard text editable in one tap.
  - **On-Demand Stage Card** (appears below the orb *only* when relevant; disappears when idle):
    - **Pending Read-Back Card** (highest priority, largest element on screen while active): spoken confirmation sentence printed above, large amount/customer/kind summary, expiry countdown ring, and two equal-weight ≥ 56 px buttons: **`✓ Haan`** and **`✕ Nahi`** (or disambiguation pick cards for C3/C4).
    - **Last Action / Answer Card:** clean, high-contrast summary card for the latest saved entry, balance query, or daily total (with 1 contextual action like *"Bill dekhein"* or *"Undo"* when appropriate, plus replay speaker icon).
- **Bottom Thumb Dock (Voice Stage):**
  - Row of up to **3 contextual ghost chips** (*"Sharma ji ko 200 udhaar"*, *"Aaj ka total"*, *"Kiska baaki hai"*) — automatically hidden while listening, speaking, or while a pending confirmation card is open.
  - Single compact **Keyboard toggle button (`[⌨]`)** tucked cleanly at the right edge (or pressing `/` / `Cmd+K` on desktop). Tapping `[⌨]` smoothly expands a single-line text input bar with Send button (and pauses active mic listening while typing per K18 §2); dismissing or submitting collapses back to the clean stage.
  - **What is removed:** The separate duplicate bottom Agent Bar (`#agent-bar`), the redundant `talk` view (merged into `home`), the 4 home nav tiles, and the 4 mini-pills row (`auto_send`, `demo_script`, etc. — moved neatly into Settings `⚙` or onboarding).

### 4.3 Non-Voice Browsing Views (`khata`, `customer`, `bills`, `bill`, `today`, `setup`)
- Tapping `Khata`, `Bills`, `Today`, or `⚙` (or saying *"khata dikhao"*, *"bills"*, *"aaj ka hisaab"*, *"settings"*) opens that view cleanly with a **Back to Voice** arrow (`←`) and the same top browse strip.
- **Minimal buttons inside browsed views:**
  - **Khata:** Search box + filter chips (`Sab / Baaki / Aaj`) + tappable customer rows (with subtle `1, 2, 3…` position badges shown *only* while a voice session is active so *"pehla kholo"* works). Secondary actions (Add Customer) stay clean and singular.
  - **Customer:** Prominent balance hero + 2 primary actions (*Payment / Sale* — pre-fills or opens voice) + WhatsApp remind/statement + append-only ledger history with 2-step reversal. Rename/phone-edit tucked behind a single `Edit` toggle instead of sprawling inline forms.
  - **Bills & Bill Detail:** Clean list of bills; Bill detail keeps primary actions (`PDF`, `Share`, `Copy`) and tucks `Cancel bill` in a low-emphasis footer link with 2-step confirmation.
  - **Today:** Net total hero, credit vs. cash vs. payments breakdown, and today's entries.
  - **Setup (`⚙`):** Shop details, items/tax table, voice preferences (voice on/off, push-to-talk vs. continuous session, auto-send, speech speed), theme (light/dark), and demo data loader.
- **Floating Mini-Orb on Browsed Views:** A compact 56 px floating orb sits in the bottom-right thumb zone on all browsed views (alongside a tiny `[⌨]` button), showing live mic state (`Sun raha hoon`) and a slim floating caption pill if a voice command or confirmation occurs while browsing. If a money command is spoken from a browsed view, the Pending Read-Back Card appears as a crisp bottom overlay sheet so the user never loses context.

---

## 5. Voice-Native Engine Architecture (K18 Core)

### 5.1 Pure Voice Session State Machine (`src/voice/session.ts`)
Pure TypeScript module (no DOM, no `Date.now()` — timestamps passed in):
- **States:** `off | starting | listening | hearing | understanding | asking | acting | speaking | paused | error`
- **Transitions & Safety Rules (K18 §2, §7):**
  - Tap orb → `starting` → `listening` (continuous counter session; auto-returns to `listening` after `speaking` finishes). Optional push-to-talk setting in Setup for noisy counters.
  - **Half-duplex & barge-in (builder call):** While `speaking`, raw mic PCM capture stays muted/dropped (preserving echo safety on noisy shop speakers), so interruption during active TTS is instant via **Orb tap** or the inline **`Ruko` pill**. In `session.ts`, any in-flight transcript arriving during `speaking` is ignored unless it is a barge-in phrase (`ruko`, `stop`, `bas`, `रुको`, `बस`), which interrupts speech and returns to `listening` (or `off` for `bas`) and never confirms a write.
  - **Safe Spoken Confirmation (`canConfirmByVoice`):** Returns `true` *only* when:
    1. Either the engine has an active pending write (`session.pending !== null`) OR the UI has a `pendingConfirmAction` (for `confirm`-risk non-ledger voice commands),
    2. Read-back TTS has **finished playing** (`readbackFinished === true`, state is not `speaking`),
    3. Utterance is a whole-utterance affirmative (`haan`, `ji`, `sahi hai`, `yes`, `हाँ`, `जी`, `सही है` — NOT `"haan lekin..."` or background fragments),
    4. Pending write has not expired (`!pendingExpired`).
  - **Auto-close:** Idle for `60_000 ms` (`IDLE_CLOSE_MS`) or `document.hidden` transitions cleanly to `off` with no spoken noise.
  - **Typing priority:** Typing in the text input transitions `listening → paused` until submitted or cleared.

### 5.2 Unified Voice Command Registry (`src/voice/commands.ts`)
Pure TypeScript module replacing ad-hoc matching in `src/ai/voiceNav.ts` (keeping `voiceNav.ts` as a thin backwards-compatible re-export or migrating its callers/tests cleanly so no existing eval regresses):
- **Structure:**
  ```ts
  export type RiskLevel = "safe" | "confirm" | "money";
  export interface VoiceCommand {
    id: string;
    phrases: Record<Lang, string[]>;
    risk: RiskLevel;
  }
  ```
- **Risk Handling:**
  - `safe`: Executes immediately + speaks a short 2–4 word confirmation (*"Khata khul gaya."*). Includes: navigate (`home`, `khata`, `bills`, `today`, `setup`, `back`), open customer by name, open list item by position (`pehla`, `doosra`, `teesra` / `first`, `second`), khata filters (`baaki`, `aaj`, `sab`), settings (`Hindi/English/Hinglish karo`, `dark/light mode`, `awaaz band/chalu`), load demo (kept immediate for backwards compatibility with existing `voiceNav`/`agentBar` tests), help (`kya bol sakta hoon` / `help`), session (`bas`, `ruko`).
  - `confirm` (builder call): Tracked via a lightweight `pendingConfirmAction` alongside `engine.Session.pending`. Speaks consequence and waits for explicit yes (voice or tap) before executing (`remove phone`, `cancel bill` — which extracts an inline reason or prompts for one if missing). For browser-gesture-gated actions (`wa-remind`, `share` requiring `window.open`/`navigator.share`), voice prepares the action, reads the summary aloud, and presents a single large `"Bhejein / Share"` tap button per K18 §0.
  - `money`: Registry returns `null` (reusing `MONEY_OR_TX_WORDS`, `CONFIRM_OR_GREET`, `QUESTION_OR_QUERY_WORDS` guards) so K04/K05 parser + engine always handle sales, credit, payments, reversals, and queries.
- **Coverage Guard:** `src/voice/commands.test.ts` scans all `data-act="..."` attributes in `src/ui/app.ts` and fails if any interactive action is neither mapped to a command ID nor explicitly documented in `NON_VOICE_ACTIONS` with a reason (e.g. `"needs browser gesture"`, `"manual fallback"`).

---

## 6. What's Left to the Builder

- Exact CSS animations/keyframes for the orb states (`listening` breathing halo, `hearing` level ring, `understanding` shimmer, `speaking` pulse) and reduced-motion fallbacks.
- Exact earcon frequencies/durations via Web Audio API (soft tick on heard, confirm chime on saved, low tone on error) using existing `playTone` helper.
- Whether `src/ui/app.ts` is kept in one file or split cleanly into helper render modules (e.g., `src/ui/voiceStage.ts`) to stay readable.
- Exact phrasing of the 2–3 contextual ghost chips per view in `hi`, `hinglish`, and `en` (must exist in all 3 languages in `src/ui/labels.ts`).

---

## 7. Success Criteria

1. **Voice Session Unit Tests (`src/voice/session.test.ts`):** Pass 100% covering every state transition, half-duplex TTS ignore, barge-in (`ruko`/`bas`), safe confirm rejection during TTS / on `"haan lekin"` / after expiry, valid confirm after read-back, 60 s idle close, and page-hidden close.
2. **Command Registry & Coverage Tests (`src/voice/commands.test.ts`):** Pass 100% verifying all 3 languages (`hi`, `hinglish`, `en`) on every command, `null` return for money/confirm/query utterances, position selection (`pehla`/`doosra`), and 100% `data-act` coverage against `src/ui/app.ts`.
3. **VoiceNav Eval Tier (`evals/scenarios/voicenav/`, builder call per K18 §12):** At least 60 scenarios across Hindi, Hinglish, and English (including customer-vs-command clashes, ambiguous names, money-word guards, and background-speech fragments) wired into `npm run eval` with its own `EVAL` line.
4. **Zero Regressions:** `npm test`, `npm run eval`, `npm run build`, and `npm run gate` all pass cleanly.
5. **Minimal UI Verification (Browser at 360 × 780 & 1280 × 800):**
   - Default screen shows the unified Voice Stage (no duplicate Agent Bar, no 4 nav tiles, no 4 mini-pills).
   - Non-voice user can tap `Khata`, open a customer, tap `Bills`, open a bill, tap `Today`, and tap `⚙` without using voice.
   - Voice flow (`khata dikhao` → `Sharma ji kholo` → `200 udhaar` → `haan`) completes smoothly with live captions, clear orb states, and zero horizontal overflow (`scrollWidth <= clientWidth`).
   - Keyboard fallback (`[⌨]` button and `/` / `Cmd+K`) opens cleanly and pauses listening while typing.
6. **Privacy & Hygiene:** No transcript/name/phone/amount logged; `src/ui/hygiene.test.ts` passes (no `toFixed`/`parseFloat`, every empty catch has a `// why:` comment ≥ 4 words).

---

## 8. Assumptions (please correct any that don't fit)

1. **First-tap mic start:** Browser security blocks auto-starting the microphone on page load without a user gesture, so the app opens calmly on the Voice Stage ready for one tap on the Orb—and once tapped, stays in a continuous hands-free counter session until 60 s idle or `"bas"`.
2. **Onboarding (builder call):** First-time users (`!saved.session`) keep the existing 3-step onboarding wizard (`onbStep: 1 | 2 | 3`) and 1-tap "Load Sample Shop" button, with a mic button on Step 1 to dictate the shop name into the input cleanly.
3. **Existing `voiceNav.ts` compatibility:** Keeping `parseVoiceControl` backed by the new `src/voice/commands.ts` registry ensures existing `src/ai/voiceNav.test.ts` and `src/ui/agentBar.test.ts` keep passing without weakening any test.

---

## 9. Not Doing (and Why)

- **Always-on wake word ("Hey Lekhni"):** High battery drain, privacy risk in a public shop, and unreliable in mobile browsers; deferred per K18 §10.
- **Replacing Web Speech / local Whisper STT backend:** Out of scope for this UI/UX + voice-control redesign; we reuse the existing `ListenController`, `VoiceInput`, `LocalStt`, and `NeuralTtsEngine` in `src/voice/`.
- **High-amount tap-only threshold UI:** Mentioned in K18 §7.2 as pilot-configured; we'll leave a clean hook in `session.ts` (`highAmountTapThresholdPaise: number | null`) defaulting to `null` until pilot data sets a number.

---

## 10. Engineering Reference & Boundaries

- **Commands:**
  - Install: `npm ci` (if `node_modules` missing in worktree)
  - Unit tests: `npm test`
  - Evals: `npm run eval`
  - Build: `npm run build`
  - Dev server: `npm run dev` (Vite on port 5173)
  - Release gate: `npm run gate`
- **Key Files:**
  - New: `src/voice/session.ts`, `src/voice/session.test.ts`, `src/voice/commands.ts`, `src/voice/commands.test.ts`, `evals/scenarios/voicenav/`, `evals/voicenav.eval.test.ts`
  - Modified: `src/ui/app.ts`, `src/ui/style.css`, `src/ui/labels.ts`, `src/ui/agentBar.ts`, `src/ai/voiceNav.ts`, `package.json`
- **Boundaries:**
  - **Always do:** Keep money as integer paise; keep parser/ledger/session/commands pure (no `Date.now()`, no `fetch`, no DOM); add labels in all 3 languages (`hi`, `hinglish`, `en`); run `npm test`, `npm run eval`, and `npm run build` before completion.
  - **Ask first:** Adding any new npm dependency, changing ledger/bill data schemas, or altering locked rules L1–L8.
  - **Never do:** Auto-confirm money writes, log customer names/phones/transcripts, use `toFixed`/`parseFloat` in `src/ui`, use forbidden words ("submitted", "filed", "approved", "guaranteed"), or weaken/delete failing tests.
