# K25 — Unified voice command registry and voicenav eval tier

**Goal:** replace ad-hoc voice intent matching in `src/ai/voiceNav.ts` with a single multilingual command registry (`src/voice/commands.ts`), enforce 100% `data-act` UI coverage, and add a 60+ scenario `voicenav` tier to `npm run eval`.
**Depends on:** K04 (parser), K18 §3 & §12, K24 (session). **Budget:** 3 h.

## 1. Command registry (`src/voice/commands.ts`)
Pure module: no DOM, no `fetch`, no `Date.now()`, no ledger mutation.

```ts
export type RiskLevel = "safe" | "confirm" | "money";

export interface VoiceCommand {
  id: string;
  risk: RiskLevel;
  phrases: Record<Lang, string[]>;
  uiActions: string[]; // data-act values in src/ui/app.ts mapped to this command
}
```

- **Risk rules:**
  - `safe`: runs immediately and speaks a 2–4 word acknowledgement (`"Khata khul gaya."`). Covers:
    - Navigation: `nav.home`, `nav.khata`, `nav.bills`, `nav.today`, `nav.setup`, `nav.back`
    - Customer open by name: `customer.open` (never merges two matches — ambiguous names return `null` so the engine/UI asks)
    - List selection by position: `list.pick` (`"pehla"`, `"doosra"`, `"teesra"`, `"chautha"`, `"paanchva"`, `"first"`..`"fifth"`, `"1"`..`"5"`)
    - Khata filters: `khata.filter` (`"sab"`, `"baaki"`, `"advance"`, `"aaj"`)
    - Settings: `settings.lang`, `settings.theme`, `settings.voice`
    - Help: `help` (`"kya bol sakta hoon"`, `"help"`, `"madad"`)
    - Session / demo: `session.stop` (`"bas"`, `"band karo"`), `session.barge_in` (`"ruko"`, `"stop"`), `demo.load`
  - `confirm`: speaks the consequence and waits for explicit yes (voice or tap) via `pendingConfirmAction` in the UI (`customer.remove_phone`, `bill.cancel`, `customer.wa_remind`, `bill.share`). Browser-gesture actions (`wa_remind`, `share`) prepare the text and present one large tap hand-off button (K18 §0).
  - `money`: never executed by the registry. `matchVoiceCommand` returns `null` whenever `MONEY_OR_TX_WORDS`, `CONFIRM_OR_GREET`, or `QUESTION_OR_QUERY_WORDS` match, so K04/K05 always owns sales, credit, payments, reversals, and queries.

## 2. `data-act` coverage guard
- `NON_VOICE_ACTIONS: Readonly<Record<string, string>>` documents every `data-act` in `src/ui/app.ts` that is intentionally non-voice (e.g., `"manual keyboard fallback"`, `"needs browser gesture"`, `"notice dismiss"`).
- `src/voice/commands.test.ts` scans `src/ui/app.ts` for all `data-act="..."` attributes and fails if any `data-act` is neither in a `VOICE_COMMANDS[i].uiActions` entry nor in `NON_VOICE_ACTIONS` with a non-empty reason.

## 3. Backwards compatibility (`src/ai/voiceNav.ts`)
- `parseVoiceControl(text, customers)` delegates to `matchVoiceCommand(text, customers)` and maps `VoiceAction`-compatible results so `src/ai/voiceNav.test.ts` and `src/ui/agentBar.test.ts` pass with zero regressions.

## 4. VoiceNav eval tier (`evals/scenarios/voicenav/`)
- `evals/scenarios/voicenav/voicenav.json`: at least 60 scenarios across `hi`, `hinglish`, and `en`, including:
  - Navigation, customer open (Latin + Devanagari), list position (`pehla`..`paanchva`)
  - Clashes: customer named `"Khata"` / `"Bill"`, two matching customers, `"khata mein 200 likho"` (must return `null` for K04/K05)
  - Question guards (`"aaj ka total"`, `"kiska baaki hai"` → `null`)
  - Confirm-risk commands (`wa_remind`, `cancel_bill`, `remove_phone`)
  - Settings, help, barge-in, stop, and background-speech fragments.
- `evals/voicenav.eval.test.ts`: wired into `package.json` `"eval"` script, printing `EVAL x/y voicenav scenarios passed`.

## 5. Checks
- `src/voice/commands.test.ts`:
  - Every `VOICE_COMMANDS` entry has non-empty `hi`, `hinglish`, `en` phrase arrays.
  - Every `data-act` in `src/ui/app.ts` is covered by `uiActions` or `NON_VOICE_ACTIONS`.
  - Money, confirm, and question utterances return `null`.
  - Position picking (`pehla`/`doosra`/`first`) returns 0-based index.
- `src/ai/voiceNav.test.ts` and `src/ui/agentBar.test.ts` pass unchanged.
- `npm run eval` prints `EVAL x/y voicenav scenarios passed` (≥ 60 scenarios) alongside existing eval tiers with 0 regressions.
