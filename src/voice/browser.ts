// K06 §1. On-device provider: wraps the phone browser's speech recogniser (Web Speech API).
// The recogniser captures the microphone itself, so the Blob argument is unused. Audio is never handed to us.
import { SpeechError, type SpeechProvider, type Transcript, type TranscribeOpts } from "./types";

export interface Recognition {
  text: string;
  confidence: number | null;
}

/** Injected so tests can use a fake recogniser. Returns the transcript of one utterance. */
export type Recognise = (lang: TranscribeOpts["lang"]) => Promise<Recognition>;

const LANG_TAG: Record<TranscribeOpts["lang"], string> = {
  hi: "hi-IN",
  // shortcut: the Web Speech API has no Hinglish tag, so Hinglish uses hi-IN. Upgrade if the measurement shows a gap.
  hinglish: "hi-IN",
  en: "en-IN",
};

export class BrowserSpeechProvider implements SpeechProvider {
  readonly name = "on-device";

  constructor(private readonly recognise: Recognise | null) {}

  async transcribe(_audio: Blob | null, opts: TranscribeOpts): Promise<Transcript> {
    if (!this.recognise) throw new SpeechError("unsupported", "no on-device speech recogniser");
    let r: Recognition;
    try {
      r = await this.recognise(opts.lang);
    } catch (e) {
      if (e instanceof SpeechError) throw e;
      throw new SpeechError("provider", "on-device recogniser failed");
    }
    return { text: r.text, confidence: r.confidence, costPaise: 0 };
  }
}

interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string; confidence: number }>> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
}
type RecognitionCtor = new () => RecognitionLike;

/** Real recogniser from the browser, or null when the browser has none. Not unit-tested (needs a browser). */
export function webSpeechRecogniser(): Recognise | null {
  const g = globalThis as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  const Ctor = g.SpeechRecognition ?? g.webkitSpeechRecognition;
  if (!Ctor) return null;
  return (lang) =>
    new Promise<Recognition>((resolve, reject) => {
      const r = new Ctor();
      r.lang = LANG_TAG[lang];
      r.interimResults = false;
      r.maxAlternatives = 1;
      r.continuous = false;
      let settled = false;
      r.onresult = (ev) => {
        settled = true;
        const alt = ev.results[0]?.[0];
        // Browsers report 0 when they do not know the confidence. Treat that as unknown.
        const conf = alt && alt.confidence > 0 ? alt.confidence : null;
        resolve({ text: alt?.transcript ?? "", confidence: conf });
      };
      r.onerror = (ev) => {
        settled = true;
        if (ev.error === "no-speech") resolve({ text: "", confidence: null });
        else if (ev.error === "network") reject(new SpeechError("offline", "speech needs network"));
        else reject(new SpeechError("provider", `recogniser error: ${ev.error}`));
      };
      r.onend = () => {
        if (!settled) resolve({ text: "", confidence: null });
      };
      r.start();
    });
}
