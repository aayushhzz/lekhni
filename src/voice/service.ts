// K06 §1–§5. Orchestrates one voice input: cloud (only when enabled and under the cap), then on-device, then a
// typed-input message. Speech never writes to the ledger. The result is a transcript for the parser (K04).
import type { Lang } from "../engine/types";
import type { Command } from "../parser/types";
import { assertPaise, type Paise } from "../domain/money";
import type { DailyCostCap } from "./cap";
import { voiceReply, type VoiceKey } from "./replies";
import { SpeechError, type SpeechProvider, type Transcript } from "./types";

export interface VoiceOptions {
  cloud: SpeechProvider | null;
  onDevice: SpeechProvider | null;
  /** Off by default (K06 §4: the default is on-device until the measurement decides). */
  cloudEnabled: boolean;
  cap: DailyCostCap;
  /** Worst-case cost of one cloud call. The cap is checked against this before the call. Set by the caller from the provider contract. */
  cloudCeilingPaise: Paise;
  /** Confidence below this adds "Pakka?" through the existing parser flag. Tune after the measurement. */
  lowConfidenceBelow: number;
}

export interface VoiceRequest {
  shopId: string;
  /** Shop-local day key, "YYYY-MM-DD". Passed in: this module never reads the clock. */
  dayKey: string;
  lang: Lang;
  hintTerms: string[];
  /** Audio for cloud providers. Null for on-device capture. Dropped when the call returns; never stored. */
  audio: Blob | null;
}

export type VoiceFailure = "offline" | "silence" | "unsupported" | "provider";

export type VoiceOutcome =
  | { ok: true; text: string; low: boolean; costPaise: Paise; via: string; notice: string | null }
  | { ok: false; reason: VoiceFailure; message: string };

export class VoiceInput {
  constructor(private readonly opts: VoiceOptions) {
    assertPaise(opts.cloudCeilingPaise);
  }

  async transcribe(req: VoiceRequest): Promise<VoiceOutcome> {
    const topts = { lang: req.lang, hintTerms: req.hintTerms };
    let notice: string | null = null;

    const { cloud, cloudEnabled, cap, cloudCeilingPaise } = this.opts;
    if (cloudEnabled && cloud) {
      if (cap.allows(req.shopId, req.dayKey, cloudCeilingPaise)) {
        try {
          const t = await cloud.transcribe(req.audio, topts);
          return this.accept(req, t, cloud.name);
        } catch (e) {
          // Cloud failed (offline, provider error, disabled): fall back to on-device below.
          if (!(e instanceof SpeechError)) throw e;
        }
      } else {
        notice = voiceReply(req.lang, "cap_switched");
      }
    }

    const device = this.opts.onDevice;
    if (!device) return this.fail(req, "unsupported");
    try {
      const t = await device.transcribe(req.audio, topts);
      const out = this.accept(req, t, device.name);
      return out.ok && notice ? { ...out, notice } : out;
    } catch (e) {
      const kind = e instanceof SpeechError ? e.kind : "provider";
      if (kind === "offline") return this.fail(req, "offline");
      if (kind === "unsupported" || kind === "disabled") return this.fail(req, "unsupported");
      return this.fail(req, "provider");
    }
  }

  private accept(req: VoiceRequest, t: Transcript, via: string): VoiceOutcome {
    // The cost was incurred even when the transcript is empty, so it counts toward the cap.
    if (t.costPaise > 0) this.opts.cap.record(req.shopId, req.dayKey, t.costPaise);
    const text = t.text.trim();
    if (text === "") return this.fail(req, "silence");
    const low = t.confidence !== null && t.confidence < this.opts.lowConfidenceBelow;
    return { ok: true, text, low, costPaise: t.costPaise, via, notice: null };
  }

  private fail(req: VoiceRequest, reason: VoiceFailure): VoiceOutcome {
    const key: Record<VoiceFailure, VoiceKey> = {
      offline: "offline_type",
      silence: "say_again",
      unsupported: "type_instead",
      provider: "type_instead",
    };
    return { ok: false, reason, message: voiceReply(req.lang, key[reason]) };
  }
}

/** Feeds a low-confidence voice transcript into the existing "Pakka?" rule (K04 §4, K05 §4). Other commands pass through. */
export function withVoiceConfidence(cmd: Command, low: boolean): Command {
  if (!low) return cmd;
  if (cmd.intent === "sale" || cmd.intent === "payment") return { ...cmd, confidence: "low" };
  return cmd;
}
