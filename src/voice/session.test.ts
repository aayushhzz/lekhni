// K24 §4 checks. Pure state machine and confirm guards; no clock, no DOM, no network.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  canConfirmByVoice,
  createVoiceSession,
  IDLE_CLOSE_MS,
  isBargeInPhrase,
  isWholeAffirmative,
  transitionSession,
  type VoiceSessionEvent,
  type VoiceSessionState,
} from "./session";

const T0 = 1_000_000;

function run(s: VoiceSessionState, events: VoiceSessionEvent[], nowMs = T0): VoiceSessionState {
  return events.reduce((acc, e) => transitionSession(acc, e, nowMs), s);
}

/** A session that has finished a read-back and is listening, with nothing pending. */
function listeningAfterReadback(): VoiceSessionState {
  return run(createVoiceSession(), [
    { type: "start" },
    { type: "mic_ready" },
    { type: "speech_start" },
    { type: "segment", text: "sharma ji 200 udhaar" },
    { type: "understood", summary: "Sharma ji — ₹200 udhaar" },
    { type: "ask" },
    { type: "tts_start" },
    { type: "tts_end" },
  ]);
}

const pending = { hasPending: true, expired: false };

describe("transitionSession: happy path and every transition (K24 §1)", () => {
  it("off → starting → listening → hearing → understanding → asking → speaking → listening", () => {
    let s = createVoiceSession();
    expect(s.phase).toBe("off");
    s = transitionSession(s, { type: "start" }, T0);
    expect(s.phase).toBe("starting");
    s = transitionSession(s, { type: "mic_ready" }, T0 + 5);
    expect(s.phase).toBe("listening");
    expect(s.lastActivityMs).toBe(T0 + 5);
    s = transitionSession(s, { type: "speech_start" }, T0 + 10);
    expect(s.phase).toBe("hearing");
    s = transitionSession(s, { type: "interim", text: "sharma ji" }, T0 + 11);
    expect(s.interimText).toBe("sharma ji");
    s = transitionSession(s, { type: "segment", text: "sharma ji 200 udhaar" }, T0 + 20);
    expect(s.phase).toBe("understanding");
    expect(s.interimText).toBe("");
    s = transitionSession(s, { type: "understood", summary: "Sharma ji — ₹200 udhaar" }, T0 + 21);
    expect(s.understoodAs).toBe("Sharma ji — ₹200 udhaar");
    s = transitionSession(s, { type: "ask" }, T0 + 22);
    expect(s.phase).toBe("asking");
    expect(s.readbackFinished).toBe(false);
    s = transitionSession(s, { type: "tts_start" }, T0 + 23);
    expect(s.phase).toBe("speaking");
    s = transitionSession(s, { type: "tts_end" }, T0 + 30);
    expect(s.phase).toBe("listening");
    expect(s.readbackFinished).toBe(true);
  });

  it("understanding → acting → speaking → off when not continuous", () => {
    let s = createVoiceSession(false);
    s = run(s, [{ type: "start" }, { type: "mic_ready" }, { type: "segment", text: "bill 12 bhejo" }]);
    s = transitionSession(s, { type: "act" }, T0);
    expect(s.phase).toBe("acting");
    s = transitionSession(s, { type: "tts_start" }, T0);
    expect(s.phase).toBe("speaking");
    s = transitionSession(s, { type: "tts_end" }, T0);
    expect(s.phase).toBe("off");
  });

  it("ignores events that do not fit the phase", () => {
    const s = createVoiceSession();
    expect(transitionSession(s, { type: "speech_start" }, T0)).toBe(s);
    expect(transitionSession(s, { type: "segment", text: "x" }, T0)).toBe(s);
    expect(transitionSession(s, { type: "tts_end" }, T0)).toBe(s);
  });

  it("error and stop", () => {
    const s = run(createVoiceSession(), [{ type: "start" }, { type: "mic_ready" }]);
    const e = transitionSession(s, { type: "error", message: "mic denied" }, T0);
    expect(e.phase).toBe("error");
    expect(e.errorText).toBe("mic denied");
    const again = transitionSession(e, { type: "start" }, T0);
    expect(again.phase).toBe("starting");
    expect(again.errorText).toBe("");
    expect(transitionSession(s, { type: "stop" }, T0).phase).toBe("off");
  });
});

describe("half-duplex and barge-in (K18 §2)", () => {
  it("\"haan\" during speaking is ignored", () => {
    const speaking = run(listeningAfterReadback(), [{ type: "segment", text: "x" }, { type: "tts_start" }]);
    expect(speaking.phase).toBe("speaking");
    const after = transitionSession(speaking, { type: "transcript", text: "haan" }, T0);
    expect(after).toBe(speaking);
    expect(canConfirmByVoice(speaking, { ...pending, text: "haan" })).toBe(false);
  });

  it("\"ruko\" during speaking → listening with readbackFinished false", () => {
    const speaking = run(listeningAfterReadback(), [{ type: "segment", text: "x" }, { type: "tts_start" }]);
    const s = transitionSession(speaking, { type: "transcript", text: "ruko" }, T0 + 50);
    expect(s.phase).toBe("listening");
    expect(s.readbackFinished).toBe(false);
    expect(s.lastActivityMs).toBe(T0 + 50);
  });

  it("\"bas\" during speaking → off", () => {
    const speaking = run(listeningAfterReadback(), [{ type: "segment", text: "x" }, { type: "tts_start" }]);
    expect(transitionSession(speaking, { type: "transcript", text: "bas" }, T0).phase).toBe("off");
  });

  it("\"bas\" while listening also ends the session", () => {
    const s = listeningAfterReadback();
    expect(transitionSession(s, { type: "transcript", text: "bas" }, T0).phase).toBe("off");
  });

  it("a normal utterance while listening does not change the session by itself", () => {
    const s = listeningAfterReadback();
    expect(transitionSession(s, { type: "transcript", text: "haan" }, T0)).toBe(s);
  });
});

describe("idle close, page hidden, typing pause (K18 §2)", () => {
  it("tick after 60 s idle closes listening → off", () => {
    const s = transitionSession(listeningAfterReadback(), { type: "tick" }, T0);
    expect(s.phase).toBe("listening");
    const last = listeningAfterReadback().lastActivityMs;
    expect(transitionSession(listeningAfterReadback(), { type: "tick" }, last + IDLE_CLOSE_MS - 1).phase).toBe("listening");
    expect(transitionSession(listeningAfterReadback(), { type: "tick" }, last + IDLE_CLOSE_MS).phase).toBe("off");
  });

  it("IDLE_CLOSE_MS is 60_000", () => {
    expect(IDLE_CLOSE_MS).toBe(60_000);
  });

  it("tick does not close while speaking", () => {
    const speaking = run(listeningAfterReadback(), [{ type: "segment", text: "x" }, { type: "tts_start" }]);
    expect(transitionSession(speaking, { type: "tick" }, T0 + 120_000).phase).toBe("speaking");
  });

  it("page_hidden moves any active phase to off", () => {
    const phases = [
      listeningAfterReadback(),
      run(createVoiceSession(), [{ type: "start" }]),
      run(listeningAfterReadback(), [{ type: "segment", text: "x" }]),
    ];
    for (const s of phases) expect(transitionSession(s, { type: "page_hidden" }, T0).phase).toBe("off");
  });

  it("typing_start pauses listening; typing_clear resumes it", () => {
    const paused = transitionSession(listeningAfterReadback(), { type: "typing_start" }, T0);
    expect(paused.phase).toBe("paused");
    expect(transitionSession(paused, { type: "tick" }, T0 + IDLE_CLOSE_MS * 2).phase).toBe("paused");
    const resumed = transitionSession(paused, { type: "typing_clear" }, T0 + 7);
    expect(resumed.phase).toBe("listening");
    expect(resumed.lastActivityMs).toBe(T0 + 7);
  });

  it("a reply does not start while paused, so typing pause stays put", () => {
    const paused = transitionSession(listeningAfterReadback(), { type: "typing_start" }, T0);
    expect(transitionSession(paused, { type: "tts_start" }, T0).phase).toBe("paused");
  });
});

describe("isWholeAffirmative (K24 §2)", () => {
  it.each(["haan", "haa", "ha", "ji", "sahi hai", "theek hai", "thik hai", "ok", "okay", "yes", "हाँ", "हां", "जी", "सही है", "ठीक है"])(
    "accepts %s",
    (t) => expect(isWholeAffirmative(t)).toBe(true),
  );

  it("normalises case, spaces and trailing punctuation", () => {
    expect(isWholeAffirmative("  Haan. ")).toBe(true);
    expect(isWholeAffirmative("YES!")).toBe(true);
    expect(isWholeAffirmative("जी।")).toBe(true);
  });

  it.each(["haan lekin 500 kar do", "haan bhai", "haan 200", "nahi", "", "ok ruko"])("rejects %j", (t) => {
    expect(isWholeAffirmative(t)).toBe(false);
  });
});

describe("isBargeInPhrase (K18 §2)", () => {
  it("maps stop and end phrases", () => {
    expect(isBargeInPhrase("ruko")).toBe("stop_speech");
    expect(isBargeInPhrase("stop")).toBe("stop_speech");
    expect(isBargeInPhrase("रुको")).toBe("stop_speech");
    expect(isBargeInPhrase("bas")).toBe("end_session");
    expect(isBargeInPhrase("band karo")).toBe("end_session");
    expect(isBargeInPhrase("बस")).toBe("end_session");
    expect(isBargeInPhrase("बंद करो")).toBe("end_session");
    expect(isBargeInPhrase("haan")).toBeNull();
  });
});

describe("canConfirmByVoice (K24 §2, K18 §7)", () => {
  const readback = listeningAfterReadback();

  it("true for each affirmative once read-back has finished on an unexpired pending write", () => {
    for (const text of ["haan", "जी", "sahi hai", "yes"]) {
      expect(canConfirmByVoice(readback, { ...pending, text })).toBe(true);
    }
  });

  it("false while speaking", () => {
    const speaking = run(readback, [{ type: "segment", text: "x" }, { type: "tts_start" }]);
    expect(canConfirmByVoice(speaking, { ...pending, text: "haan" })).toBe(false);
  });

  it("false when read-back has not finished", () => {
    const asking = run(createVoiceSession(), [
      { type: "start" },
      { type: "mic_ready" },
      { type: "segment", text: "x" },
      { type: "understood", summary: "s" },
      { type: "ask" },
    ]);
    expect(asking.readbackFinished).toBe(false);
    expect(canConfirmByVoice(asking, { ...pending, text: "haan" })).toBe(false);
  });

  it("false for an utterance with extra words", () => {
    expect(canConfirmByVoice(readback, { ...pending, text: "haan lekin 500 kar do" })).toBe(false);
  });

  it("false after the pending write expired, or with nothing pending", () => {
    expect(canConfirmByVoice(readback, { hasPending: true, expired: true, text: "haan" })).toBe(false);
    expect(canConfirmByVoice(readback, { hasPending: false, expired: false, text: "haan" })).toBe(false);
  });

  it("false above the high-amount tap threshold, true at or below it", () => {
    const opts = { ...pending, text: "haan", highAmountTapThresholdPaise: 500_000 };
    expect(canConfirmByVoice(readback, { ...opts, amountPaise: 500_001 })).toBe(false);
    expect(canConfirmByVoice(readback, { ...opts, amountPaise: 500_000 })).toBe(true);
    expect(canConfirmByVoice(readback, { ...opts, amountPaise: 20_000 })).toBe(true);
  });

  it("rejects a non-integer paise amount", () => {
    expect(() =>
      canConfirmByVoice(readback, { ...pending, text: "haan", amountPaise: 1.5, highAmountTapThresholdPaise: 500_000 }),
    ).toThrow(RangeError);
  });
});

describe("transitionSession purity (K24 §1 source check)", () => {
  it("session.ts has no DOM, fetch, or clock", () => {
    const src = readFileSync(fileURLToPath(new URL("./session.ts", import.meta.url)), "utf8");
    for (const banned of [/Date\.now\(/, /\bfetch\s*\(/, /\bdocument\./, /\bwindow\./, /\bnew Date\(/, /\bconsole\./]) {
      expect(src).not.toMatch(banned);
    }
  });
});
