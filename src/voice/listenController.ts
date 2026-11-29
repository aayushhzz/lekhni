// K06 §8. Mic session rules as a pure state machine. Time is passed in; this module never reads the clock.
// A "segment" is a stretch of speech that ends at a 5 s pause (or at a press): its audio goes to the model.
// The mic closes after 60 s with no text, or on a press.

export const PAUSE_MS = 1600;
export const IDLE_CLOSE_MS = 60000;
/** RMS level above which a block counts as speech. Tuned for laptop and phone mics with noise suppression on. */
export const SPEECH_RMS = 0.005;

export type ListenAction = { kind: "segment" } | { kind: "close"; reason: "idle" | "user" };

export class ListenController {
  private hasSpeech = false;
  private lastSpeechAt = 0;
  private lastTextAt: number;

  constructor(startedAt: number) {
    this.lastTextAt = startedAt;
  }

  /** One audio block's level. Returns an action when a segment should be cut now. */
  level(rms: number, now: number): ListenAction | null {
    if (rms >= SPEECH_RMS) {
      this.hasSpeech = true;
      this.lastSpeechAt = now;
    }
    return this.tick(now);
  }

  /** Called on a timer, and after each level. */
  tick(now: number): ListenAction | null {
    if (this.hasSpeech && now - this.lastSpeechAt >= PAUSE_MS) {
      this.hasSpeech = false;
      return { kind: "segment" };
    }
    if (now - this.lastTextAt >= IDLE_CLOSE_MS) return { kind: "close", reason: "idle" };
    return null;
  }

  /** A segment produced non-empty text. Resets the idle timer. */
  text(now: number): void {
    this.lastTextAt = now;
  }

  /** The shopkeeper pressed the mic again. Sends any speech heard so far, then closes. */
  press(): ListenAction[] {
    const out: ListenAction[] = [];
    if (this.hasSpeech) {
      this.hasSpeech = false;
      out.push({ kind: "segment" });
    }
    out.push({ kind: "close", reason: "user" });
    return out;
  }
}
