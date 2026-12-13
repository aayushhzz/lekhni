# Voice-Native Stage & Minimal UI/UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform Lekhni into a voice-native, minimal-button app driven by a pure voice session state machine and unified command registry, while preserving a clean 1-tap non-voice fallback (`Khata · Bills · Today · ⚙`) and keyboard input (`[⌨]`).

**Architecture:** Two pure, DOM-free core modules (`src/voice/session.ts` for continuous counter session lifecycle + half-duplex/confirm safety, and `src/voice/commands.ts` for multilingual command matching + `data-act` coverage) feed a unified Single-Canvas Voice Stage in `src/ui/app.ts` and `src/ui/style.css`. Money writes always route through the existing K04/K05 parser and engine (`src/parser`, `src/engine`) with read-back confirmation.

**Tech Stack:** TypeScript 5.9, Vite 8, Vitest 5, vanilla DOM + CSS (Editorial Counter tokens in `src/ui/style.css`), Web Audio API earcons, existing `ListenController` / `LocalStt` / `NeuralTtsEngine`.

**Spec:** [docs/specs/2026-12-13-voice-native-stage-design.md](../specs/2026-12-13-voice-native-stage-design.md)

---

## Global Constraints

- **Money is integer paise.** Never float, never `toFixed(`, never `parseFloat(` in `src/ui`.
- **Ledger is append-only.** Undo is reversal only; every money write requires `confirmedByUser: true` after read-back (L2, L3).
- **Parser never guesses.** Money/confirm/question utterances return `null` from the command registry so K04/K05 handles them (L4).
- **Pure core modules.** `src/voice/session.ts` and `src/voice/commands.ts` have zero DOM, zero `fetch`, and zero `Date.now()` (timestamps passed in).
- **All 3 languages.** Every label in `src/ui/labels.ts` and every command in `src/voice/commands.ts` must have `hi`, `hinglish`, and `en` entries.
- **Privacy & hygiene.** Never log transcripts, names, phones, or amounts. Every empty `catch` in `src/ui` must have a `/* why: ... */` comment of ≥ 4 words (`src/ui/hygiene.test.ts`).
- **Forbidden words.** Never use `"submitted"`, `"filed"`, `"approved"`, or `"guaranteed"` in any UI or spoken copy.

## Review Focus

1. **TTS echo / mid-sentence "haan":** Spoken `"haan"` arriving while TTS is still playing (`speaking`) or with trailing words (`"haan lekin..."`) must never confirm a pending write.
2. **Customer named like a command word:** A customer named `"Khata"` or `"Bill"` or two matching customers must not silently navigate or merge; ambiguous matches must return `null` or ask via disambiguation.
3. **Money utterance containing `"khata"`:** `"Sharma ji ke khata mein 200 likho"` must be owned by K04/K05 (`matchVoiceCommand` returns `null`), not hijacked by `nav.khata`.
4. **Browser-gesture-gated actions by voice:** `"Sharma ji ko yaad dilao"` (`wa_remind`) or `"bill bhejo"` (`share`) must not fail silently on async voice `"haan"`; it must prepare the summary and show a single large tap hand-off button.
5. **Typing / backgrounding while mic is open:** Typing in `#typebox` must pause listening (`listening → paused`), and `document.hidden` or 60 s of silence must close the mic session cleanly without speaking.

---

### Task 1: Pure Voice Session State Machine (`src/voice/session.ts`)

**Files:**
- Create: `src/voice/session.ts`
- Test: `src/voice/session.test.ts`

**Interfaces:**
- Produces:
  - `VoiceSessionPhase`: `"off" | "starting" | "listening" | "hearing" | "understanding" | "asking" | "acting" | "speaking" | "paused" | "error"`
  - `VoiceSessionState`: `{ phase: VoiceSessionPhase; continuous: boolean; lastActivityMs: number; readbackFinished: boolean; interimText: string; understoodAs: string; errorText: string }`
  - `IDLE_CLOSE_MS = 60_000`
  - `createVoiceSession(continuous?: boolean): VoiceSessionState`
  - `transitionSession(state: VoiceSessionState, event: VoiceSessionEvent, nowMs: number): VoiceSessionState`
  - `isWholeAffirmative(text: string): boolean`
  - `isBargeInPhrase(text: string): "stop_speech" | "end_session" | null`
  - `canConfirmByVoice(state: VoiceSessionState, opts: { hasPending: boolean; expired: boolean; text: string; amountPaise?: number | null; highAmountTapThresholdPaise?: number | null }): boolean`

- [ ] **Step 1: Write failing tests in `src/voice/session.test.ts`**

Write tests covering:
- `createVoiceSession()` starts in `"off"` with `readbackFinished: false`.
- Lifecycle transitions: `off --(start)--> starting --(mic_ready)--> listening --(speech_start)--> hearing --(segment)--> understanding --(ask)--> asking --(tts_start)--> speaking --(tts_end, continuous:true)--> listening` (and `tts_end, continuous:false --> off`).
- Barge-in during `speaking`: `transcript("ruko")` returns `listening` (`readbackFinished: false`); `transcript("bas")` returns `off`; non-barge-in `transcript("haan")` during `speaking` is ignored (stays `speaking`).
- `canConfirmByVoice`:
  - returns `false` when `state.phase === "speaking"` or `readbackFinished === false`
  - returns `false` for `"haan lekin 500 kar do"` or `"haan bhai"`
  - returns `false` when `expired === true` or `hasPending === false`
  - returns `false` when `amountPaise > highAmountTapThresholdPaise` (e.g. `600000 > 500000`)
  - returns `true` for `"haan"`, `"जी"`, `"sahi hai"`, `"yes"` when `hasPending && !expired && readbackFinished && state.phase !== "speaking"`.
- Idle & visibility: `tick(nowMs)` after `IDLE_CLOSE_MS` (60,000 ms) from `listening` transitions to `off`; `page_hidden` transitions any active phase to `off`.
- Typing priority: `typing_start` transitions `listening` → `paused`; `typing_clear` transitions `paused` → `listening`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/voice/session.test.ts`
Expected: FAIL with cannot find module `./session`.

- [ ] **Step 3: Implement `src/voice/session.ts`**

Implement the pure state machine and safety predicates. Keep zero DOM imports and zero `Date.now()` calls. Normalize utterance text with trim + lowercase + punctuation strip before matching `AFFIRMATIVE_PHRASES` (`haan`, `haa`, `ha`, `ji`, `sahi hai`, `theek hai`, `ok`, `okay`, `yes`, `हाँ`, `हां`, `जी`, `सही है`, `ठीक है`) and `BARGE_IN` (`ruko`, `stop`, `रुको` → `"stop_speech"`; `bas`, `band karo`, `बस`, `बंद करो` → `"end_session"`).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/voice/session.test.ts`
Expected: PASS (all tests green).

- [ ] **Step 5: Commit**

```bash
git add src/voice/session.ts src/voice/session.test.ts
git commit -m "feat(voice): add pure voice session state machine and confirm safety guards"
```

---

### Task 2: Unified Voice Command Registry & `data-act` Coverage (`src/voice/commands.ts`)

**Files:**
- Create: `src/voice/commands.ts`
- Create: `src/voice/commands.test.ts`
- Modify: `src/ai/voiceNav.ts` (delegate `parseVoiceControl` to `matchVoiceCommand` so existing callers/tests stay green)

**Interfaces:**
- Consumes: `VoiceView`, `VoiceAction`, `VoiceCustomerRef` from `../ai/voiceNav` (or re-exported from `commands.ts`), `nameTokens` from `../engine/resolve`.
- Produces:
  - `RiskLevel = "safe" | "confirm" | "money"`
  - `VoiceCommand`: `{ id: string; risk: RiskLevel; phrases: Record<Lang, string[]>; uiActions: string[] }`
  - `MatchedVoiceCommand`: `{ id: string; risk: RiskLevel; action: VoiceAction | { type: "list_pick"; index: number } | { type: "khata_filter"; chip: "all" | "due" | "adv" | "today" } | { type: "help" } | { type: "session_stop" } | { type: "barge_in" } | { type: "wa_remind"; customerId?: string } | { type: "cancel_bill"; reason?: string } | { type: "remove_phone"; customerId?: string } }`
  - `VOICE_COMMANDS: readonly VoiceCommand[]`
  - `NON_VOICE_ACTIONS: Readonly<Record<string, string>>` (every non-voice `data-act` in `src/ui/app.ts` mapped to a plain-English reason)
  - `matchVoiceCommand(text: string, customers: VoiceCustomerRef[]): MatchedVoiceCommand | null`

- [ ] **Step 1: Write failing tests in `src/voice/commands.test.ts`**

Write tests asserting:
1. Every entry in `VOICE_COMMANDS` has non-empty `phrases.hi`, `phrases.hinglish`, and `phrases.en`.
2. Money utterances (`"Sharma ji ko 200 udhaar"`, `"2 kilo chawal 120 cash"`, `"Sharma ji ke khata mein 500 likho"`), confirm words (`"haan"`, `"nahi"`), and questions (`"aaj ka total kitna hua"`, `"kiska kitna baaki hai"`) all return `null` from `matchVoiceCommand`.
3. `safe` commands match across all 3 languages: `nav.khata`, `nav.bills`, `nav.today`, `nav.setup`, `nav.home`, `nav.back`, `list.pick` (`"pehla kholo"`, `"doosra"`, `"open first"` → `index: 0` / `1`), `khata.filter` (`"baaki dikhao"`, `"aaj wale"`), `settings.lang`, `settings.theme`, `settings.voice`, `help` (`"kya bol sakta hoon"`, `"help"`), `session.stop` (`"bas"`, `"band karo"`).
4. `confirm` commands return `risk: "confirm"`: `customer.wa_remind`, `bill.cancel`, `customer.remove_phone`.
5. `data-act` coverage check: reads `src/ui/app.ts`, extracts every `data-act="..."` attribute value, and asserts each one is either listed in a `VOICE_COMMANDS[i].uiActions` array or present in `NON_VOICE_ACTIONS` with a non-empty reason. (Skip/allow this check to pass once Task 4 updates `app.ts`, or map current `app.ts` actions first and update in Task 4 — keep it passing at every commit!)

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/voice/commands.test.ts`
Expected: FAIL with cannot find module `./commands`.

- [ ] **Step 3: Implement `src/voice/commands.ts` and update `src/ai/voiceNav.ts`**

Move/unify the transliteration, token matching, and `MONEY_OR_TX_WORDS` / `CONFIRM_OR_GREET` / `QUESTION_OR_QUERY_WORDS` guards from `src/ai/voiceNav.ts` into `src/voice/commands.ts`. Have `parseVoiceControl` in `src/ai/voiceNav.ts` call `matchVoiceCommand` and map `VoiceAction`-compatible results so `src/ai/voiceNav.test.ts` and `src/ui/agentBar.test.ts` continue to pass unchanged.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/voice/commands.test.ts src/ai/voiceNav.test.ts src/ui/agentBar.test.ts`
Expected: PASS (all green).

- [ ] **Step 5: Commit**

```bash
git add src/voice/commands.ts src/voice/commands.test.ts src/ai/voiceNav.ts
git commit -m "feat(voice): add unified multilingual voice command registry with data-act coverage"
```

---

### Task 3: VoiceNav 60+ Scenario Eval Tier (`evals/scenarios/voicenav/`)

**Files:**
- Create: `evals/scenarios/voicenav/voicenav.json`
- Create: `evals/voicenav.eval.test.ts`
- Modify: `package.json` (add `evals/voicenav.eval.test.ts` to `"eval"` script)

**Interfaces:**
- Consumes: `matchVoiceCommand` from `../src/voice/commands`
- Produces: `npm run eval` prints `EVAL x/y voicenav scenarios passed` alongside existing eval tiers.

- [ ] **Step 1: Create `evals/scenarios/voicenav/voicenav.json` and `evals/voicenav.eval.test.ts`**

Author at least 60 scenarios across `hi`, `hinglish`, and `en` covering:
- Navigation (`khata`, `bills`, `today`, `setup`, `home`, `back`)
- Customer open (`"Sharma ji ka khata kholo"`, Devanagari `"शर्मा जी का खाता खोलो"`)
- Clashes & disambiguation (customer named `"Khata"`, two `"Sharma"` customers → must not silently pick one)
- Money-word guards (`"Sharma ji ke khata mein 200 likho"`, `"200 rupaye udhaar"`, `"500 diye"` → `null`)
- Question guards (`"aaj ka total batao"`, `"kiska baaki hai"` → `null`)
- List position (`"pehla kholo"`, `"doosra"`, `"open third"`)
- Filters, settings (`lang`, `theme`, `voice`), help, barge-in (`ruko`), stop (`bas`), confirm-risk (`wa_remind`, `cancel_bill`, `remove_phone`), and background-speech fragments (`"haan lekin"`, `"um"`).

- [ ] **Step 2: Run eval to verify**

Run: `npm run eval`
Expected: `EVAL 60/60 voicenav scenarios passed` (or ≥ 60) and all existing eval tiers pass with 0 regressions.

- [ ] **Step 3: Commit**

```bash
git add evals/scenarios/voicenav/voicenav.json evals/voicenav.eval.test.ts package.json
git commit -m "test(eval): add 60+ scenario voicenav eval tier"
```

---

### Task 4: Single-Canvas Voice Stage UI & Quiet Non-Voice Fallback (`src/ui/`)

**Files:**
- Modify: `src/ui/labels.ts`
- Modify: `src/ui/app.ts`
- Modify: `src/ui/style.css`
- Modify: `src/voice/commands.ts` (sync `NON_VOICE_ACTIONS` / `uiActions` with any refactored `data-act` names in `app.ts`)

**Interfaces:**
- Consumes: `createVoiceSession`, `transitionSession`, `canConfirmByVoice`, `IDLE_CLOSE_MS` from `../voice/session`; `matchVoiceCommand` from `../voice/commands`.
- Produces: Unified Voice Stage on `home` (with `talk` merged into `home`), quiet `Khata · Bills · Today` browse strip + `⚙` settings, `[⌨]` collapsible inline text input, floating 56 px mini-orb on browsed views, `pendingConfirmAction` overlay/card for `confirm`-risk commands and browser-gesture `"Bhejein / Share"` hand-off, and Step 1 onboarding mic button.

- [ ] **Step 1: Add required labels in `src/ui/labels.ts` (all 3 languages)**

Add keys for:
- `orb_tap_to_speak` ("बोलने के लिए दबाएँ" / "Bolne ke liye dabayein" / "Tap to speak")
- `orb_listening` ("सुन रहा हूँ" / "Sun raha hoon" / "Listening")
- `orb_understanding` ("समझ रहा हूँ…" / "Samajh raha hoon…" / "Understanding…")
- `understood_as` ("समझा गया:" / "Samjha gaya:" / "Understood as:")
- `orb_error_recover` ("समझ नहीं आया। दोबारा बोलें, या लिखें।" / "Samajh nahi aaya. Dobara bolein, ya likhein." / "Didn't catch that. Speak again, or type.")
- `help_try_saying` ("आप बोल सकते हैं:" / "Aap bol sakte hain:" / "You can say:")
- `confirm_send_tap` ("भेजें / शेयर करें" / "Bhejein / Share" / "Send / Share")
- `voice_settings` ("आवाज़ सेटिंग्स" / "Voice settings" / "Voice settings")
- `continuous_mode` ("लगातार सुनें (काउंटर मोड)" / "Continuous listening (Counter mode)" / "Continuous listening (Counter mode)")
- `type_toggle` ("टाइप करें" / "Type karein" / "Type")

Run `npx vitest run src/ui/ui.test.ts` to verify all label keys exist in `hi`, `hinglish`, and `en`.

- [ ] **Step 2: Refactor `src/ui/app.ts` to the Single-Canvas Voice Stage**

Key changes in `src/ui/app.ts`:
1. Merge `talk` view into `home` (`View` type drops `"talk"`, `goto({ name: "talk" })` routes to `"home"`).
2. Remove the duplicate external `#agent-bar` (`renderBar()` / `barSkeleton()`), remove the 4 home nav tiles (`nav-tile`), and remove the 4 `voice-actions` mini-pills row (move `auto_send`, `continuous_mode`, `voiceOut`, and `demo_script` into `setup` Settings).
3. Update `header()` to render the slim topbar (Brand mark + Shop name → `home`, Language pill, Settings `⚙`) + the quiet 3-tab browse strip (`Khata · Bills · Today`).
4. Drive the Voice Stage (`#voice-orb`, live status label, dimmed interim / final caption, `"Understood as"` line, inline `Ruko` barge-in pill while `speaking`, Pending Read-Back Card or `pendingConfirmAction` card, and up to 3 disappearing ghost chips + `[⌨]` keyboard toggle) from `VoiceSessionState` (`src/voice/session.ts`).
5. Wire `matchVoiceCommand` (`src/voice/commands.ts`) in `runText` / `listen` so:
   - `safe` commands execute immediately and speak a 2–4 word confirmation.
   - `list_pick` opens the 1-based item from the current Khata or Bills list; show subtle `1, 2, 3…` position badges on rows only when `ui.voiceSession.phase !== "off"`.
   - `confirm` commands set `ui.pendingConfirmAction` and read the consequence aloud; `wa_remind` / `share_last_bill` prepare the message and display a single large `"Bhejein / Share"` tap button (`K18 §0`).
   - `canConfirmByVoice` gates spoken `"haan"` confirmation.
   - `document.visibilitychange` (`document.hidden`) and the 60 s idle timer transition `voiceSession` to `"off"` silently.
   - Typing in `#typebox` dispatches `typing_start` (pausing mic) and submitting/clearing dispatches `typing_clear`.
6. Render the compact 56 px floating mini-orb + `[⌨]` button in the bottom-right thumb zone on all browsed views (`khata`, `customer`, `bills`, `bill`, `today`, `setup`), and show a bottom overlay sheet if a pending read-back is active while browsing.
7. Add a mic button on Onboarding Step 1 (`onbStep === 1`) so first-time users can speak their shop name into the input.

- [ ] **Step 3: Update `src/ui/style.css` for the Single-Canvas Voice Stage & Reduced Motion**

- Style the slim topbar + quiet hairline `Khata · Bills · Today` browse strip.
- Style the 84–96 px centered `#voice-orb` with distinct visual states (`idle`, `is-listening`, `is-hearing`, `is-understanding`, `is-speaking`, `is-error`), plus `@media (prefers-reduced-motion: reduce)` static ring/bar fallbacks.
- Style the `"Understood as"` pill, inline `Ruko` barge-in button, disappearing ghost chips + `[⌨]` dock, collapsible inline `#typebox` bar, and the 56 px floating mini-orb on browsed views.
- Ensure zero horizontal overflow at `360 × 780` and `1280 × 800`, and body font size ≥ 18 px.

- [ ] **Step 4: Run unit tests and type-check/build**

Run: `npm test && npm run build`
Expected: `src/voice/commands.test.ts` (`data-act` coverage), `src/ui/hygiene.test.ts`, `src/ui/ui.test.ts`, `src/ui/polish.test.ts`, and `npm run build` all PASS.

- [ ] **Step 5: Commit**

```bash
git add src/ui/labels.ts src/ui/app.ts src/ui/style.css src/voice/commands.ts
git commit -m "feat(ui): redesign Lekhni to Single-Canvas Voice Stage with quiet non-voice fallback"
```

---

### Task 5: End-to-End Verification & Browser Checks

**Files:**
- Verify: all tests, evals, release gate, and live UI in browser at `360 × 780` and `1280 × 800`.

- [ ] **Step 1: Run full automated suite**

Run: `npm test && npm run eval && npm run build && npm run gate`
Expected: All unit tests green, all eval tiers green (including `EVAL x/y voicenav scenarios passed`), Vite build clean, release gate passes.

- [ ] **Step 2: Browser verification (360 × 780 mobile & 1280 × 800 desktop)**

Start dev server (`npm run dev`) and verify in browser:
1. Default Voice Stage renders with the centered Voice Orb, quiet `Khata · Bills · Today` strip, up to 3 ghost chips, and `[⌨]` toggle — zero duplicate Agent Bar, zero nav tiles, zero mini-pill row.
2. Non-voice fallback: tap `Khata`, open a customer, tap `Bills`, open a bill, tap `Today`, tap `⚙` — all reachable without voice.
3. Keyboard toggle `[⌨]` (and `/` / `Cmd+K`) opens inline input; typing `"Sharma ji ko 200 udhaar"` shows the Pending Read-Back Card with large `✓ Haan` / `✕ Nahi` buttons.
4. `document.documentElement.scrollWidth <= document.documentElement.clientWidth` at both `360 × 780` and `1280 × 800`.

---

## Self-Review Check

- **Spec coverage:** Every section of `docs/specs/2026-12-13-voice-native-stage-design.md` maps to a task: §4 (Task 4), §5.1 (Task 1), §5.2 (Task 2), §7.3 (Task 3), §7.4–7.5 (Task 5).
- **Type consistency:** `VoiceSessionPhase`, `VoiceSessionState`, `canConfirmByVoice`, `IDLE_CLOSE_MS`, `matchVoiceCommand`, `VOICE_COMMANDS`, and `NON_VOICE_ACTIONS` match across Tasks 1, 2, 3, and 4.
- **Review Focus coverage:** All 5 Review Focus items have explicit tests in `session.test.ts`, `commands.test.ts`, or `voicenav.json`.
