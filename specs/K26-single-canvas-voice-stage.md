# K26 — Single-canvas voice stage UI and quiet non-voice fallback

**Goal:** redesign Lekhni's UI (`src/ui/app.ts`, `src/ui/style.css`, `src/ui/labels.ts`) into a calm, minimal-button Single-Canvas Voice Stage driven by K24 (`session.ts`) and K25 (`commands.ts`), while keeping a clean 1-tap non-voice fallback for browsing accounts, bills, daily summary, and settings.
**Depends on:** K08, K14, K17, K24, K25. **Refines:** K18 §5 and K14 §3. **Budget:** 4 h.

## 1. Layout & chrome reduction (`src/ui/app.ts`, `src/ui/style.css`)
- **Single Voice Stage (`home`):** Merge the separate `talk` view into `home`. Remove:
  - the duplicate external bottom `#agent-bar` (`renderBar()` / `barSkeleton()`),
  - the 4 home `nav-tile` buttons,
  - the 4 `voice-actions` mini-pills row (move `auto_send`, `continuous_mode`, `voiceOut`, and `demo_script` into `setup` Settings).
- **Slim topbar + quiet browse strip:**
  - Header: Brand mark (`ले`) + Shop name (tapping returns to Voice Stage), compact language pill (`हिं / Hi / En`), and Settings gear (`⚙` → `setup`).
  - Quiet hairline browse strip directly below: `Khata · Bills · Today` — 3 subtle text tabs with active underline when browsing. Works 100% without voice.
- **Voice Stage center:**
  - **Living Voice Orb (`#voice-orb`)** (≥ 84 px mobile, ≥ 96 px desktop) driven by `VoiceSessionState.phase`:
    - `idle` (`off`): calm emerald ring + *"Bolne ke liye dabayein"* / *"Tap to speak"*.
    - `listening`: breathing halo + live mic label (`Sun raha hoon` / `Listening`, ≥ 16 px).
    - `hearing`: mic-energy ring + dimmed live interim transcript when available (or `"Sun raha hoon…"` on batch local Whisper).
    - `understanding`: subtle shimmer + recognized text + plain **"Understood as"** line (`Samjha gaya: Sharma ji — ₹200 udhaar`).
    - `speaking`: acoustic pulse + single inline **`Ruko`** barge-in pill (tapping the Orb also stops TTS).
    - `error`: steady terracotta ring + plain recovery (*"Samajh nahi aaya. Dobara bolein, ya likhein."*) with editable last heard text.
  - **Reduced motion:** `@media (prefers-reduced-motion: reduce)` replaces breathing/waveform animations with static rings/bars.
  - **On-Demand Stage Card:** Appears below the orb *only* when active:
    - **Pending Read-Back Card** (or `pendingConfirmAction` card): largest element on screen while active, with spoken sentence above, expiry timer, and equal-weight ≥ 56 px `✓ Haan` / `✕ Nahi` buttons (or a single large `"Bhejein / Share"` tap hand-off button for browser-gesture-gated actions).
    - **Last Action / Answer Card:** clean summary card for the latest saved entry, balance, or daily total.
- **Bottom thumb dock:**
  - Up to **3 contextual ghost chips** (hidden while `listening`, `speaking`, or `pending`).
  - Single **`[⌨]`** keyboard toggle button (and `/` or `Cmd+K` shortcut) that expands a collapsible single-line text input (`#typebox`) and pauses active listening while typing (K24 `typing_start`).

## 2. Non-voice browsing views & floating mini-orb
- Tapping `Khata`, `Bills`, `Today`, or `⚙` opens that view cleanly with a `←` back button and the same top browse strip.
- Every browsed view (`khata`, `customer`, `bills`, `bill`, `today`, `setup`) renders a compact **56 px floating mini-orb** + `[⌨]` toggle in the bottom-right thumb zone so voice still works from any screen.
- If a money command is spoken from a browsed view, the Pending Read-Back Card appears as a crisp bottom overlay sheet without losing context.
- While a voice session is active (`phase !== "off"`), Khata and Bills rows show subtle `1, 2, 3…` position badges so `"pehla kholo"` / `"doosra"` is discoverable.
- Onboarding Step 1 (`onbStep === 1`) includes a mic button to dictate the shop name into the input cleanly.

## 3. Multilingual labels (`src/ui/labels.ts`) & hygiene
- Add all new UI strings (`orb_tap_to_speak`, `orb_listening`, `orb_understanding`, `understood_as`, `orb_error_recover`, `help_try_saying`, `confirm_send_tap`, `voice_settings`, `continuous_mode`, `type_toggle`) in `hi`, `hinglish`, and `en`.
- Earcons: soft tick on heard, confirm chime on saved, low tone on error via Web Audio API (`playTone`).
- Privacy & hygiene: no transcript, name, phone, or amount logged; no `toFixed(` or `parseFloat(` in `src/ui`; every empty `catch` has a `/* why: ... */` comment ≥ 4 words.

## 4. Not changing
- Domain money/tax maths, append-only ledger invariants, K04 parser, K05 confirmation engine, K15 WhatsApp message builder, K16 contact import, PDF generation.

## 5. Checks
- `npm test` (including `src/ui/ui.test.ts`, `src/ui/hygiene.test.ts`, `src/ui/polish.test.ts`, `src/voice/session.test.ts`, `src/voice/commands.test.ts`) passes 100%.
- `npm run eval` passes all tiers (including `voicenav`) with 0 regressions.
- `npm run build` and `npm run gate` pass.
- Browser check at `360 × 780` and `1280 × 800`:
  - Default Voice Stage shows centered Orb, quiet `Khata · Bills · Today` strip, ≤ 3 ghost chips, and `[⌨]` toggle (no duplicate `#agent-bar`, no 4 nav tiles, no 4 mini-pills).
  - Non-voice user can browse `Khata` → customer → `Bills` → bill → `Today` → `⚙` without touching the mic.
  - Keyboard `[⌨]` (`/` / `Cmd+K`) opens inline input; typing `"Sharma ji ko 200 udhaar"` shows Pending Read-Back Card with `✓ Haan` / `✕ Nahi`.
  - Zero horizontal overflow (`scrollWidth <= clientWidth`) on both viewports.
