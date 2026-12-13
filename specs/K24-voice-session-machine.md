# K24 — Voice session state machine and safe confirm guards

**Goal:** a pure, DOM-free voice session state machine (`src/voice/session.ts`) that drives continuous counter listening, half-duplex TTS isolation, instant barge-in, 60 s idle close, and safe spoken confirmation (`canConfirmByVoice`).
**Depends on:** K05 (engine confirmation), K06 (voice input), K18 §2 & §7. **Refines:** K18 §2 and §7 (locks half-duplex PCM muting during TTS and adds `pendingConfirmAction` support). **Budget:** 2 h.

## 1. Pure state model (`src/voice/session.ts`)
No DOM, no `fetch`, no `Date.now()` — timestamps (`nowMs`) are passed in on every call.

```ts
export type VoiceSessionPhase =
  | "off"
  | "starting"
  | "listening"
  | "hearing"
  | "understanding"
  | "asking"
  | "acting"
  | "speaking"
  | "paused"
  | "error";

export interface VoiceSessionState {
  phase: VoiceSessionPhase;
  continuous: boolean;
  lastActivityMs: number;
  readbackFinished: boolean;
  interimText: string;
  understoodAs: string;
  errorText: string;
}

export const IDLE_CLOSE_MS = 60_000;
```

- `createVoiceSession(continuous = true): VoiceSessionState` starts in `"off"`, `readbackFinished: false`, empty strings.
- `transitionSession(state, event, nowMs)` handles:
  - `start`: `off | error` → `starting` (resets `errorText`, `interimText`).
  - `mic_ready`: `starting` → `listening` (sets `lastActivityMs = nowMs`).
  - `speech_start`: `listening` → `hearing` (updates `lastActivityMs = nowMs`).
  - `interim(text)`: `hearing` → `hearing` with `interimText = text`.
  - `segment(text)`: `hearing | listening` → `understanding` (clears `interimText`, updates `lastActivityMs = nowMs`).
  - `understood(summary)`: `understanding` → `understanding` with `understoodAs = summary`.
  - `ask`: `understanding` → `asking` (`readbackFinished = false`).
  - `act`: `understanding | asking` → `acting`.
  - `tts_start`: any active phase → `speaking` (`readbackFinished = false`).
  - `tts_end`: `speaking` → `listening` when `state.continuous` is `true`, else `off`; sets `readbackFinished = true`, `lastActivityMs = nowMs`.
  - `transcript(text)`: while `speaking`, normal utterances are **ignored** (returns `state` unchanged). Only barge-in phrases (`isBargeInPhrase(text)`) interrupt: `"stop_speech"` → `listening` (`readbackFinished = false`); `"end_session"` → `off`.
  - `typing_start`: `listening | hearing` → `paused`.
  - `typing_clear`: `paused` → `listening` (`lastActivityMs = nowMs`).
  - `tick`: if `phase === "listening"` and `nowMs - state.lastActivityMs >= IDLE_CLOSE_MS`, transitions silently to `off`.
  - `page_hidden`: any phase ≠ `off` → `off`.
  - `error(message)`: any phase → `error` with `errorText = message`.
  - `stop`: any phase → `off`.

## 2. Safety predicates (L3, K18 §7)
- `isWholeAffirmative(text: string): boolean`
  - Normalises (trim, lowercase, strip trailing punctuation `. ! ? । ,`).
  - Matches **only** whole-utterance affirmatives: `"haan"`, `"haa"`, `"ha"`, `"ji"`, `"sahi hai"`, `"theek hai"`, `"thik hai"`, `"ok"`, `"okay"`, `"yes"`, `"हाँ"`, `"हां"`, `"जी"`, `"सही है"`, `"ठीक है"`.
  - `"haan lekin..."`, `"haan bhai"`, or multi-clause utterances return `false`.
- `isBargeInPhrase(text: string): "stop_speech" | "end_session" | null`
  - `"ruko"`, `"stop"`, `"रुको"` → `"stop_speech"`.
  - `"bas"`, `"band karo"`, `"बस"`, `"बंद करो"` → `"end_session"`.
- `canConfirmByVoice(state, opts): boolean`
  - `opts`: `{ hasPending: boolean; expired: boolean; text: string; amountPaise?: number | null; highAmountTapThresholdPaise?: number | null }`.
  - Returns `true` **only** when all hold:
    1. `opts.hasPending === true` and `opts.expired === false`,
    2. `state.phase !== "speaking"` and `state.readbackFinished === true`,
    3. `isWholeAffirmative(opts.text) === true`,
    4. If `opts.highAmountTapThresholdPaise != null` and `opts.amountPaise != null`, `opts.amountPaise <= opts.highAmountTapThresholdPaise`.

## 3. Not changing
- `ListenController` pause-cut timing (`src/voice/listenController.ts`), `LocalStt`, `NeuralTtsEngine`, and the K04/K05 engine confirmation logic (`src/engine/`).

## 4. Checks
- `src/voice/session.test.ts` passes 100%:
  - Every state transition (`off → starting → listening → hearing → understanding → asking/acting → speaking → listening/off`).
  - `"haan"` during `speaking` is ignored and `canConfirmByVoice` returns `false`.
  - `"haan"` when `readbackFinished === false` returns `false`.
  - `"haan lekin 500 kar do"` returns `false`.
  - `"haan"` after `expired === true` returns `false`.
  - `"haan"` above `highAmountTapThresholdPaise` returns `false`.
  - `"haan"`, `"जी"`, `"sahi hai"`, `"yes"` return `true` after read-back finishes on an unexpired pending write.
  - `"ruko"` during `speaking` transitions to `listening` with `readbackFinished: false`; `"bas"` transitions to `off`.
  - `tick` after `60_000 ms` idle transitions `listening` → `off`.
  - `page_hidden` transitions any active phase → `off`.
  - `typing_start` pauses `listening`; `typing_clear` resumes `listening`.
- Source grep confirms zero DOM, `fetch`, or `Date.now()` in `src/voice/session.ts`.
