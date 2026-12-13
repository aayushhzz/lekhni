# K18 — Voice-native UI: the whole app runs by voice

**Goal:** a shopkeeper can run the entire app without touching the screen: open a customer, record a sale, take a payment, check who owes, send a bill or reminder, change settings. The screen follows what they say and shows what the app understood. Every voice action also has a visible control (L7), and every money write is still read back and confirmed (L3).
**Depends on:** K05 (engine), K06 (voice input), K08/K14 (UI), K15 (WhatsApp), K16 (contacts), K17 (polish). **Refines:** K14 §1 and §3 (where K14 and this spec disagree on voice behaviour or layout, this spec wins). **Budget:** 10 h, in the slices of §11.

## 0. What "controlled by voice automatically" means (and does not)
- **Means:** one tap (or one phrase) starts a **counter session**; from then on the app listens for commands without another tap, runs safe commands at once, and speaks back. Navigation, search, filters, settings, opening customers and bills, reading balances, and asking for sends all work by voice. Spoken replies say what happened.
- **Does not mean:** auto-confirming money. A sale, credit, payment, reversal or bill cancel still goes through read-back and an explicit spoken or tapped yes (L3, hard rule 3). Voice never skips the read-back and never infers a customer, amount or item (L4).
- **Does not mean:** an always-on microphone. No wake word in this spec (§10). The mic is open only during a visible counter session, and the session ends on idle, on leaving the app, or on "bas".
- **Browser limits that still need a tap:** the first microphone permission, the contact picker (K16), and the share sheet each need a user gesture. The app says so aloud and shows one big button ("Chunein"); it never pretends it can do these silently.

## 1. Design direction (taste, applied to an app)
Source: the `Leonxlnx/taste-skill` repository (MIT), read on 13 Dec 2026. It is a skill for marketing sites, so only the principles that fit a counter tool are taken; its photographs, shader scenes and section templates are **not** used, and its hooks and gate scripts are not installed. K14 §1 already adopted the anti-slop standard; this section makes it concrete for voice.

Taken from the repo's rules:
1. **One system, plain copy.** One type scale, one spacing scale, one set of colour tokens (the existing tokens in `src/ui/style.css`). Short, plain Hindi/Hinglish/English lines, no jargon, no marketing tone. Every on-screen sentence is also what the app would say aloud.
2. **One thing per screen.** Each screen has one primary subject at true size (the customer's balance, the pending read-back card, the bill). Everything else is secondary.
3. **Equal edges.** Same left and right gutter on every screen; no content that touches one edge.
4. **Real product UI, not decoration.** The main visual is the live conversation and the real card the user is dealing with. No stock imagery, no generic dashboard tiles, no drawn mascots.
5. **Quiet motion layer.** Hover/press steps on buttons, a one-time entrance per screen, and one signature moment: the voice orb (§5). No tilt, no carousels, no shader or gradient scenes (a shop is a "place/other" kind in the repo's terms, so effects stay off).
6. **Anti-template check.** Before sign-off, view the screens next to a default admin template; if it could be mistaken for one, redo the layout.

Fixed by this project, not the repo:
- Palette: warm paper, deep ink, forest green primary, terracotta for amount due, cobalt for advance (tokens in `src/ui/style.css` are the source of truth; K14 §1 hex values are reconciled to them in the same commit as the code).
- Colour is never the only signal for debt or advance (K08 §5). Money columns use tabular figures.
- Hindi first; Devanagari and Latin share one baseline and size. Body text 18 px or larger.

## 2. Voice session model
A pure state machine `src/voice/session.ts` (no clock, no DOM; time passed in) drives both UI and audio:

`off → starting → listening → hearing → understanding → (asking | acting) → speaking → listening`, plus `paused` and `error`.

- **Counter session start:** tap the orb once, or press-and-hold for push-to-talk (a setting, push-to-talk is the fallback on noisy counters). Starting plays a short tone (existing `playTone`) and shows the live-mic indicator.
- **Segmenting:** keep `ListenController` (K06 §8): speech segments are cut at a pause and sent to the speech provider. Only speech segments are sent, never silence, which also keeps cost down (K06 §3).
- **Half-duplex while the app speaks:** the mic ignores input while spoken replies play, so the app never hears itself. Exceptions that work during speech: "ruko / stop / bas" (stops speech) and a tap on the orb. Neither of these can confirm a write.
- **End of session:** idle 60 s (`IDLE_CLOSE_MS`), app hidden, screen locked, "bas / band karo", or a tap. The app says nothing on a silent idle close, and shows "Mic band" with a one-tap restart.
- **Typing and tapping always work** and take priority over a half-heard phrase. Typing in the box pauses listening until sent or cleared.
- **Mic indicator** is always visible while the mic is open, on every screen, 16 px or larger, with text "Sun raha hoon" / "Listening".

## 3. Command registry: every action is a voice action
Replace the ad-hoc intents in `src/ai/voiceNav.ts` with one registry `src/voice/commands.ts`:
```ts
interface VoiceCommand {
  id: string;                        // "nav.khata", "customer.open", "bill.share", ...
  phrases: Record<Lang, string[]>;   // patterns with slots: "{name} ka khata dikhao"
  slots?: { name: SlotType }[];      // customer | bill | view | lang | on_off | amount_filter
  risk: "safe" | "confirm" | "money";
  run(ctx, slots): UiAction;         // pure: returns an action, never mutates the ledger
}
```
- **`safe`** commands run immediately (open a screen, filter, read a balance, change theme, language, voice speed).
- **`confirm`** commands (cancel a bill, remove a phone, delete a customer, send a message, import contacts, turn automation on) speak the consequence and need a yes. The second step is the K17 §2 "second tap", by voice or tap.
- **`money`** commands are not run by the registry at all. They go to the parser and engine (K04/K05), which reads back and confirms. The registry returns `null` for money, confirm-words and question utterances, as `voiceNav.ts` does today.
- **Coverage rule:** every `data-act` in `src/ui/app.ts` is either mapped to a registry id or listed in `NON_VOICE` with a reason (for example "decorative", "needs user gesture"). A test fails when a new `data-act` has neither. This keeps "everything by voice" true as the app grows.
- **Conflicts:** a customer named like a command word, or two matching customers, never runs silently. The app asks one question with large tap cards (C3). Command vs money is decided by the existing `MONEY_OR_TX_WORDS` and question-word sets; add scenarios for each clash.
- **Help is a command:** "kya bol sakta hoon / help" lists the current screen's commands as three spoken examples and shows them as chips.

## 4. What the voice can do (target coverage)
| Area | Examples (Hinglish) | Risk |
|---|---|---|
| Navigate | "khata dikhao", "aaj ka hisaab", "bills", "peeche jao", "home" | safe |
| Customers | "Sharma ji ka khata kholo", "kis par sabse zyada baaki hai", "naya customer Ramesh" | safe / confirm for create (C4) |
| Money | "Sharma ji ko 200 udhaar", "Ramesh ne 500 diye", "2 kilo chawal 120 cash" | money (K05) |
| Confirm | "haan", "nahi", "pichla hatao" | per K05 |
| Bills | "bill dikhao", "yeh bill bhejo", "bill 12 cancel karo, galat tha" | safe / confirm |
| Messages | "Sharma ji ko yaad dilao", "hisaab bhejo" (K15) | confirm (read the text aloud, then yes) |
| Contacts | "contacts se jodo" (K16) | needs one tap for the picker |
| Items | "chawal 60 rupaye kilo jodo" | read-back; tax rate and HSN are never taken from voice guesses (L5) |
| Settings | "Hindi karo", "awaaz tez", "dark mode", "voice band" | safe |
| Onboarding | shop name by voice, "starter pack lagao" (K14 §2) | read-back for shop name |
| Session | "bas", "ruko" | safe |

Consent by voice: the shopkeeper saying "customer ne haan kaha" is recorded as the K10 consent tick only after the app reads the consent line aloud and the shopkeeper confirms. It is never inferred from background speech, and the consent record keeps the same fields (K10 §4).

## 5. Screen design
- **Layout, 360 × 780:** top: shop name, language, mic indicator. Middle: the **subject** (conversation stage with the live caption, or the current customer, bill or list). Bottom, in the thumb zone: the **orb** (mic, 72 px or larger), a text box, and a row of up to three "you can say" chips for the current screen. The keyboard never covers the read-back card (K08 §3).
- **Layout, 1280 × 800:** left rail for navigation; centre: the subject; right column: the live conversation and chips. Same components, no separate desktop design.
- **The orb** is the one signature element. States: idle (calm), listening (breathing ring), hearing (waveform from mic level), understanding (short pulse), speaking (waveform from TTS), error (steady, with text). Colour plus a text label for every state. Reduced-motion setting turns waves into a static level bar.
- **Live captions:** interim transcript appears as the user speaks, in the user's script, dimmed until final. After the final transcript, the app shows what it understood in plain words ("Sharma ji — ₹200 udhaar") **before** the read-back, so a mis-hear is visible early.
- **The pending read-back card** is the largest element on screen while it exists: amount, customer, kind, and two large buttons, "Haan" and "Nahi", equal weight, 56 px or taller, with the spoken sentence printed above them. Expiry shows a timer ring and, at expiry, "samay khatam" with "dobara bolein" (K17 §4.2).
- **Screens follow the voice:** a navigation command animates to the target screen in 120–160 ms and speaks a 2–4 word acknowledgement ("Khata khul gaya."). Back works by voice and tap and restores scroll and filters.
- **Lists are speakable:** "pehla kholo", "doosra", "agla" select by position; the numbers appear on rows only while a session is open.
- **Empty and first-run states** show the three example phrases for that screen in the active language (K14 §3).
- **Errors in plain words,** never codes: "Samajh nahi aaya. Dobara bolein, ya likhein." with the last heard text shown so the user can edit it.

## 6. Speaking back
- Every reply and read-back is spoken when voice is on (K14 §3), using `src/voice/tts.ts` and `normalizeForSpeech.ts`. Amounts are spoken in Indian grouping words ("do sau rupaye"), from paise, once.
- Replies stay short: one fact, one question. Long content (a statement, a list) is shown, with a spoken one-line summary and "padhoon?" to read it out.
- Earcons: a soft tick for "heard", a different tick for "saved", a low tone for "not understood". Haptic tick on a confirmed write where supported (K08 §3).
- Speed, voice and mute are settings by voice and tap. Mute silences speech but not the screen.

## 7. Safety rules (these override convenience)
1. **A yes counts only when:** the engine is in a confirm state, the read-back has **finished playing**, the utterance is a whole-utterance affirmative ("haan", "ji", "sahi hai"), and the pending write has not expired (S5). "Haan" heard while the app is speaking, or with extra words ("haan lekin..."), does not confirm; it asks again.
2. **Second speaker risk:** a customer at the counter may say "haan". Shops can switch on **"Bade amount par tap bhi"** (a confirm needs a tap above an amount the shop sets). The default amount is chosen in the pilot, not guessed here (K12). Below it, spoken yes works.
3. **Low confidence → "Pakka?"** exactly as K05 §4. Voice does not lower or raise the bar.
4. **Never speak or log personal data into logs:** transcripts, names, phone numbers and amounts stay out of logs (K11 §4). Interim captions live in memory only.
5. **Audio is not stored** (hard rule 8). Segments are sent for transcription and dropped; no recording UI exists.
6. **Forbidden words** in every spoken or printed reply: "submitted", "filed", "approved", "guaranteed" (hard rule 9).
7. **Fallback:** if cloud speech fails or the model is down, the deterministic parser and typing still work, and the app says so in one line (DECISIONS §10).
8. **Hidden mic:** the app never opens the mic in the background; when the page is hidden the session ends.

## 8. Performance and cost budgets (targets, to be measured in the pilot)
- Local command (navigation, filter) from end of speech to screen change: aim ≤ 300 ms after the transcript arrives. Navigation is deterministic and makes no model call.
- Transcript latency is dominated by the speech provider and the pause cut (`PAUSE_MS` is 1,600 ms today). Measure on the K06 recordings; tune the pause only with data, since cutting too early splits sentences.
- Home first-load JS ≤ 150 kB gzip (K08 §4); speech, TTS and PDF load on first use.
- Speech cost per shop per month stays under the K06 §3 cap; the session ends and says so if the cap is hit, and typing continues.

## 9. Accessibility
Every orb state and every spoken confirmation has a text equivalent in an `aria-live` region. Focus order: subject, pending card, orb, text box. Works at the largest system font step and at 320 px. Reduced motion respected. The mic indicator and the "Haan/Nahi" buttons are reachable by keyboard.

## 10. Out of scope
Wake word and always-on listening (research spike later: battery, privacy, and browser limits), voice biometrics or speaker identification, on-device model training, voice-only phone calls, background mic when the app is closed, any voice path that writes money without read-back.

## 11. Build slices (each ships alone)
1. **Session state machine + half-duplex + safe confirm rules** (§2, §7). Pure module and tests first.
2. **Command registry and coverage test**, moving `voiceNav.ts` behaviour over without regressions (§3).
3. **Orb, live captions, "understood as" line, pending card redesign** (§5).
4. **Voice for every screen:** lists by position, filters, bills, settings (§4).
5. **Messages and contacts by voice** with the tap hand-offs (K15, K16).
6. **Onboarding by voice** (K14 §2) and the help command.
7. **Polish pass:** motion, reduced motion, earcons, anti-template check, K14 palette text reconciled.

## 12. Checks
- `src/voice/session.test.ts`: every state transition; "haan" during TTS does not confirm; "haan lekin" does not confirm; "haan" after read-back finished confirms; confirm after expiry is refused; "ruko" stops speech and never confirms; idle close after 60 s; hidden page ends the session.
- `src/voice/commands.test.ts`: every registry id has phrases in all three languages; coverage test over `data-act` (fails on an unmapped one); money, confirm and question utterances return `null`; each risk class behaves as §3.
- `evals/scenarios/voicenav/` (new tier in `npm run eval`, printed as its own `EVAL` line): at least 60 scenarios in Hindi, Hinglish and English including clashes (customer named like a command, two matching customers, "khata" said as a money word, background-speech fragments). No scenario is weakened to pass.
- Engine eval: a spoken sale ends at read-back, and only a valid yes writes the ledger; ledger state is unchanged by every `safe` and `confirm` command that was declined.
- Privacy test (K11): a full voice session leaves no transcript, name, number or amount in log output.
- Browser pane at 360 × 780 and 1280 × 800, with the speech fake: complete "khata dikhao → Sharma ji kholo → 200 udhaar → haan → bill bhejo → haan" without touching the screen except the permitted gesture hand-offs; no horizontal scroll; the orb state, caption and card are readable at each step.
- Lighthouse Accessibility ≥ 90 and the K14 §4 overflow matrix pass.
- `npm test` and `npm run gate` stay green; `npm run eval` shows no regression.

## 13. Build status (13 Dec 2026)
Most of this spec was delivered earlier by K24 (session machine, half-duplex, safe-confirm guard), K25 (command registry, `data-act` coverage guard, voicenav tier) and K26 (stage, orb, read-back card). This slice adds:
- **Done:** a hidden page ends the voice session and closes an open mic (§7.8), with a wiring test in `src/ui/voiceHidden.test.ts`.
- **Not built, open:**
  1. The separate "understood as" line before the read-back (§5). The read-back sentence itself is shown.
  2. Barge-in during a reply: mic audio is dropped while a reply plays (`onMicLevel` in `src/ui/app.ts`), so "ruko" and "bas" cannot be heard mid-reply. The orb tap and the stop pill stop speech.
  3. The "Bade amount par tap bhi" rule (§7.2): `canConfirmByVoice` supports the threshold, but the app does not set it, and there is no shop setting for it.
  4. The expiry timer ring (§5). The expiry text is shown.
- **Speech provider:** the on-device path is the default and cloud is an off stub (`src/voice/cloud.ts`). For the demo the founder waived the K06 measurement, so this choice was not made by measurement.
- **Not verified here:** a real microphone on a phone. Lighthouse was not run.
