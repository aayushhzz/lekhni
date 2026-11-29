// K06 §1. Speech adapter contract. Audio is passed in for the duration of one call and is never stored (K06 §6).
import type { Lang } from "../engine/types";

export interface TranscribeOpts {
  lang: Lang;
  /** Shop item and customer names. Providers that support hints use them; others ignore them. */
  hintTerms: string[];
}

export interface Transcript {
  text: string;
  /** 0..1 when the provider reports it, otherwise null (unknown, not "high"). */
  confidence: number | null;
  /** Integer paise spent on this call. 0 for on-device. */
  costPaise: number;
}

export interface SpeechProvider {
  readonly name: string;
  /** `audio` is null for on-device providers, which capture the microphone themselves. */
  transcribe(audio: Blob | null, opts: TranscribeOpts): Promise<Transcript>;
}

export type SpeechErrorKind = "offline" | "disabled" | "unsupported" | "provider";

export class SpeechError extends Error {
  constructor(readonly kind: SpeechErrorKind, message: string) {
    super(message);
    this.name = "SpeechError";
  }
}
