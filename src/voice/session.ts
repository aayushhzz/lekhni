// K24 §1–§2. Voice session state machine and safe confirm guards. Pure: no DOM, no fetch, no clock.
// Every call takes `nowMs` from the edge. Events that do not fit the current phase return the state unchanged.
import { assertPaise, type Paise } from "../domain/money";
import { IDLE_CLOSE_MS as LISTEN_IDLE_CLOSE_MS } from "./listenController";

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

/** Same 60 s as the mic controller (K06 §8). Reused, not copied. */
export const IDLE_CLOSE_MS = LISTEN_IDLE_CLOSE_MS;

export type VoiceSessionEvent =
  | { type: "start" }
  | { type: "mic_ready" }
  | { type: "speech_start" }
  | { type: "interim"; text: string }
  | { type: "segment"; text: string }
  | { type: "understood"; summary: string }
  | { type: "ask" }
  | { type: "act" }
  | { type: "tts_start" }
  | { type: "tts_end" }
  | { type: "transcript"; text: string }
  | { type: "typing_start" }
  | { type: "typing_clear" }
  | { type: "tick" }
  | { type: "page_hidden" }
  | { type: "error"; message: string }
  | { type: "stop" };

export function createVoiceSession(continuous = true): VoiceSessionState {
  return {
    phase: "off",
    continuous,
    lastActivityMs: 0,
    readbackFinished: false,
    interimText: "",
    understoodAs: "",
    errorText: "",
  };
}

/** Phases in which the app may speak a reply. Paused is excluded so a reply never ends a typing pause. */
const CAN_SPEAK: ReadonlySet<VoiceSessionPhase> = new Set(["listening", "hearing", "understanding", "asking", "acting"]);

export function transitionSession(s: VoiceSessionState, e: VoiceSessionEvent, nowMs: number): VoiceSessionState {
  switch (e.type) {
    case "start":
      if (s.phase !== "off" && s.phase !== "error") return s;
      return { ...s, phase: "starting", errorText: "", interimText: "" };
    case "mic_ready":
      if (s.phase !== "starting") return s;
      return { ...s, phase: "listening", lastActivityMs: nowMs };
    case "speech_start":
      if (s.phase !== "listening") return s;
      return { ...s, phase: "hearing", lastActivityMs: nowMs };
    case "interim":
      if (s.phase !== "hearing") return s;
      return { ...s, interimText: e.text };
    case "segment":
      if (s.phase !== "hearing" && s.phase !== "listening") return s;
      return { ...s, phase: "understanding", interimText: "", lastActivityMs: nowMs };
    case "understood":
      if (s.phase !== "understanding") return s;
      return { ...s, understoodAs: e.summary };
    case "ask":
      if (s.phase !== "understanding") return s;
      return { ...s, phase: "asking", readbackFinished: false };
    case "act":
      if (s.phase !== "understanding" && s.phase !== "asking") return s;
      return { ...s, phase: "acting" };
    case "tts_start":
      if (!CAN_SPEAK.has(s.phase)) return s;
      return { ...s, phase: "speaking", readbackFinished: false };
    case "tts_end":
      if (s.phase !== "speaking") return s;
      return { ...s, phase: s.continuous ? "listening" : "off", readbackFinished: true, lastActivityMs: nowMs };
    case "transcript":
      return onTranscript(s, e.text, nowMs);
    case "typing_start":
      if (s.phase !== "listening" && s.phase !== "hearing") return s;
      return { ...s, phase: "paused", interimText: "" };
    case "typing_clear":
      if (s.phase !== "paused") return s;
      return { ...s, phase: "listening", lastActivityMs: nowMs };
    case "tick":
      if (s.phase === "listening" && nowMs - s.lastActivityMs >= IDLE_CLOSE_MS) return { ...s, phase: "off" };
      return s;
    case "page_hidden":
      if (s.phase === "off") return s;
      return { ...s, phase: "off" };
    case "error":
      return { ...s, phase: "error", errorText: e.message };
    case "stop":
      return { ...s, phase: "off", interimText: "" };
  }
}

/** Speech during a reply is ignored, except the two barge-in phrases (K18 §2). "bas" ends the session in any active phase. */
function onTranscript(s: VoiceSessionState, text: string, nowMs: number): VoiceSessionState {
  const barge = isBargeInPhrase(text);
  if (s.phase === "speaking") {
    if (barge === "stop_speech") return { ...s, phase: "listening", readbackFinished: false, lastActivityMs: nowMs };
    if (barge === "end_session") return { ...s, phase: "off" };
    return s;
  }
  if (barge === "end_session" && s.phase !== "off" && s.phase !== "error") return { ...s, phase: "off" };
  return s;
}

/** Trim, lowercase, drop trailing punctuation (including the Devanagari danda) and collapse spaces. */
function normalise(text: string): string {
  return text.normalize("NFC").trim().toLowerCase().replace(/[\s.!?।,]+$/u, "").replace(/\s+/g, " ");
}

const AFFIRMATIVES: ReadonlySet<string> = new Set([
  "haan", "haa", "ha", "ji", "sahi hai", "theek hai", "thik hai", "ok", "okay", "yes",
  "हाँ", "हां", "जी", "सही है", "ठीक है",
]);

/** K18 §7.1. Only a whole-utterance affirmative counts. "haan lekin..." and "haan bhai" do not. */
export function isWholeAffirmative(text: string): boolean {
  return AFFIRMATIVES.has(normalise(text));
}

const STOP_PHRASES: ReadonlySet<string> = new Set(["ruko", "stop", "रुको"]);
const END_PHRASES: ReadonlySet<string> = new Set(["bas", "band karo", "बस", "बंद करो"]);

/** K18 §2. Whole-utterance phrases that interrupt speech or end the session. */
export function isBargeInPhrase(text: string): "stop_speech" | "end_session" | null {
  const t = normalise(text);
  if (STOP_PHRASES.has(t)) return "stop_speech";
  if (END_PHRASES.has(t)) return "end_session";
  return null;
}

export interface VoiceConfirmOpts {
  hasPending: boolean;
  expired: boolean;
  text: string;
  amountPaise?: Paise | null;
  /** Above this amount a spoken yes is not enough (K18 §7.2). Null or unset: no amount rule. */
  highAmountTapThresholdPaise?: Paise | null;
}

/** K24 §2 and K18 §7.1–7.2. The only path from a spoken word to a confirmed money write. */
export function canConfirmByVoice(state: VoiceSessionState, opts: VoiceConfirmOpts): boolean {
  if (!opts.hasPending || opts.expired) return false;
  if (state.phase === "speaking" || !state.readbackFinished) return false;
  if (!isWholeAffirmative(opts.text)) return false;
  if (opts.highAmountTapThresholdPaise != null && opts.amountPaise != null) {
    assertPaise(opts.highAmountTapThresholdPaise);
    assertPaise(opts.amountPaise);
    if (opts.amountPaise > opts.highAmountTapThresholdPaise) return false;
  }
  return true;
}
