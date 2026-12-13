# K06 — Voice input and speech provider

**Goal:** get a reliable Hinglish transcript from a shopkeeper's voice at a counter with background noise, at a cost that fits the B2B monthly fee (`docs/PIVOT.md` §9).
**Depends on:** K01 open decision "speech provider". **Budget:** 2 h for the adapter and a measurement plan. Real choice made after the measurement in §4.

## 1. The adapter
```ts
interface SpeechProvider {
  name: string;
  transcribe(audio: Blob, opts: { lang: "hi" | "en" | "hinglish"; hintTerms: string[] }): Promise<{ text: string; confidence: number | null; costPaise: number }>;
}
```
- `hintTerms` are the shop's item and customer names. Providers that support hints use them; others ignore them. The parser (K04) still does the matching.
- Two providers planned: a **cloud** provider (for example Sarvam's speech-to-text, which lists Hindi and Hinglish support) and an **on-device** fallback (the phone's built-in speech recogniser, used by the browser's speech API). Neither is chosen until §4 is done.
- Calls are made only from the device, through a small server route that keeps the API key on the server. The key is never in the app.

## 2. Input paths
1. **Tap the mic, speak one command, release.** Max 15 seconds. The transcript appears in the text box.
2. **Type.** Always available.
3. **Wispr Flow or the phone keyboard's own voice input** types into the same box. The app doesn't know or care which.
4. **Voice note forwarded from WhatsApp** (later, after the pilot): needs the WhatsApp API decision (K01 §8).

Whichever path is used, the transcript goes through the same parser and read-back. Speech never writes to the ledger directly.

## 3. Cost guardrail
- Budget: **≤ ₹3 per shop per day** of speech cost at pilot volume (a shop does about 30 voice commands a day, average 4 seconds each). Our sign-up price must cover speech plus hosting with margin; this figure is the check.
- Per-shop daily cap on cloud speech calls. After the cap, the app switches to on-device speech or typing and tells the shop why.
- Cost is recorded per call in `costPaise` and summed per shop per day (for the pilot dashboard, K12).

## 4. Measurement plan (decides the provider)
1. Record 5 shopkeepers (with consent, demo phrases only, no customer names) reading 20 real phrases each from the parser set (K04 scenarios), at a real counter, with the radio on.
2. Run each provider on the same recordings. Measure: word error rate on the item and number words, and parser pass rate on the transcripts.
3. Measure latency from release to text, on a ₹8,000 Android phone over 3G-equivalent data.
4. Decide: the cheapest provider whose parser pass rate is within 3 points of the best and whose latency is under 3 seconds.

## 5. Failure handling
- No network: the app says "Internet nahi hai — type karein", and keeps the typed text. The recording isn't kept.
- Empty or silent transcript → "Phir se boliye" (say it again). No write.
- Confidence below threshold (provider reports it) → the read-back adds "Pakka?" (K05 §4).

## 6. Privacy
- Audio is not stored after transcription. The transcript is stored only as the source of an entry (`source: "voice"`).
- The provider's data-retention setting must be "no retention" or the closest available, and this is written in the provider contract before pilot.
- A notice in the app says audio is sent to the speech provider to convert it to text.

## 7. Checks
- Adapter tests with a fake provider: the cap, the failure paths, the cost sum.
- Measurement report written to `docs/speech-measurement.md` with the numbers, before the provider is chosen. Until then, the default is the on-device path, and the cloud path is off.

## 8. Local mic (addendum, 29 Nov 2026)
The browser's built-in recogniser is replaced for the mic button. It was silent or unsupported in some browsers and sent audio to a third party.

**Features**
- F1. One local model: `Hirecentive-D3l/Whisper-Hindi2Hinglish-Swift-ONNX` (Oriserve Whisper-Hindi2Hinglish-Swift, Whisper-base size, q8, about 102 MB). Hindi and English input; Hindi comes out as romanized Hinglish. Chosen over whisper-tiny, which gave unusable Hindi. Files ship as our own static assets (`public/models`, `public/ort`). Files over 25 MiB are split and joined at load. No runtime call goes to any third-party host.
- F2. The model loads lazily on the first mic press, with a visible percent. If loading fails, a message says to type, and typing works.
- F3. Press the mic to start. Press it again to cancel any spoken reply, send the speech heard so far to the model, and close the mic.
- F4. A 5 s pause after speech sends that segment to the model. The mic stays open.
- F5. The mic closes after 60 s with no text.
- F6. Audio is not stored. Recorded PCM is cleared on every take and on close. The WAV Blob lives for one call.
- F7. Typing and Wispr or phone-keyboard dictation are unchanged.

**Scope out**
- Real microphone on a phone: not verified here.
- A larger Whisper model for better Hindi accuracy: a later decision, after measurement.

**Checks**
- `src/voice/listenController.test.ts`: segment, idle close, press rules, with a fake clock.
- `src/voice/localStt.test.ts`: lazy load, load failure and retry, split-file join, no audio kept.
- `src/voice/localStt.sample.test.ts`: a real WAV through the model (run with `STT_SAMPLE`).
