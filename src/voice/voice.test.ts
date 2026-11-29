// K06 §7 checks: cap, failure paths, cost sum, low-confidence flag, cloud off by default, audio never stored, no keys.
import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DailyCostCap } from "./cap";
import { BrowserSpeechProvider } from "./browser";
import { CloudSpeechStub } from "./cloud";
import { VOICE_REPLIES } from "./replies";
import { VoiceInput, withVoiceConfidence, type VoiceOptions, type VoiceRequest } from "./service";
import { SpeechError, type SpeechProvider, type Transcript, type TranscribeOpts } from "./types";
import type { Lang } from "../engine/types";
import type { Command } from "../parser/types";

interface Fake extends SpeechProvider {
  calls: number;
  seen: { audio: Blob | null; opts: TranscribeOpts }[];
}

/** Fake provider: returns the scripted result, or throws the scripted error. */
function fake(name: string, script: Transcript | SpeechError): Fake {
  const p: Fake = {
    name,
    calls: 0,
    seen: [],
    async transcribe(audio, opts) {
      p.calls++;
      p.seen.push({ audio, opts });
      if (script instanceof SpeechError) throw script;
      return script;
    },
  };
  return p;
}

const tr = (text: string, costPaise = 0, confidence: number | null = 0.9): Transcript => ({ text, confidence, costPaise });

function setup(over: Partial<VoiceOptions> = {}, capPaise = 300) {
  const cap = new DailyCostCap(capPaise);
  const opts: VoiceOptions = {
    cloud: null,
    onDevice: null,
    cloudEnabled: false,
    cap,
    cloudCeilingPaise: 10,
    lowConfidenceBelow: 0.7,
    ...over,
  };
  return { cap, voice: new VoiceInput(opts) };
}

const req = (over: Partial<VoiceRequest> = {}): VoiceRequest => ({
  shopId: "shop-1",
  dayKey: "2026-11-29",
  lang: "hinglish",
  hintTerms: ["atta", "Ramesh"],
  audio: null,
  ...over,
});

describe("DailyCostCap", () => {
  it("allows a call that fits and refuses one that would cross the cap", () => {
    const cap = new DailyCostCap(300);
    expect(cap.allows("s", "d", 300)).toBe(true);
    cap.record("s", "d", 295);
    expect(cap.allows("s", "d", 5)).toBe(true);
    expect(cap.allows("s", "d", 6)).toBe(false);
  });

  it("keeps shops and days apart", () => {
    const cap = new DailyCostCap(100);
    cap.record("a", "2026-11-29", 100);
    expect(cap.allows("a", "2026-11-29", 1)).toBe(false);
    expect(cap.allows("b", "2026-11-29", 1)).toBe(true);
    expect(cap.allows("a", "2026-11-30", 1)).toBe(true);
  });

  it("sums cost across calls exactly (integer paise)", () => {
    const cap = new DailyCostCap(1000);
    cap.record("s", "d", 7);
    cap.record("s", "d", 5);
    cap.record("s", "d", 9);
    expect(cap.spentOn("s", "d")).toBe(21);
    expect(cap.spentOn("other", "d")).toBe(0);
  });

  it("rejects floats, negatives and bad caps", () => {
    expect(() => new DailyCostCap(2.5)).toThrow();
    expect(() => new DailyCostCap(-1)).toThrow();
    const cap = new DailyCostCap(100);
    expect(() => cap.record("s", "d", 1.5)).toThrow();
    expect(() => cap.record("s", "d", -3)).toThrow();
  });
});

describe("VoiceInput: cloud is off by default", () => {
  it("never calls the cloud provider when cloudEnabled is false", async () => {
    const cloud = fake("cloud", tr("should not happen", 5));
    const device = fake("on-device", tr("atta do kilo"));
    const { voice } = setup({ cloud, onDevice: device, cloudEnabled: false });
    const out = await voice.transcribe(req());
    expect(cloud.calls).toBe(0);
    expect(device.calls).toBe(1);
    expect(out).toMatchObject({ ok: true, via: "on-device", text: "atta do kilo" });
  });

  it("the cloud stub rejects as disabled without touching the network", async () => {
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    try {
      await expect(new CloudSpeechStub().transcribe()).rejects.toMatchObject({ kind: "disabled" });
      expect(spy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("VoiceInput: cloud path and cap", () => {
  it("uses cloud when enabled and under the cap, and records its cost", async () => {
    const cloud = fake("cloud", tr("ramesh ko 50 ka udhaar", 4));
    const device = fake("on-device", tr("unused"));
    const { voice, cap } = setup({ cloud, onDevice: device, cloudEnabled: true });
    const out = await voice.transcribe(req());
    expect(out).toMatchObject({ ok: true, via: "cloud", costPaise: 4, notice: null });
    expect(device.calls).toBe(0);
    expect(cap.spentOn("shop-1", "2026-11-29")).toBe(4);
  });

  it("switches to on-device with a notice once the cap cannot fit another call", async () => {
    const cloud = fake("cloud", tr("cloud text", 1));
    const device = fake("on-device", tr("device text"));
    const { voice, cap } = setup({ cloud, onDevice: device, cloudEnabled: true, cloudCeilingPaise: 10 }, 10);
    cap.record("shop-1", "2026-11-29", 5); // 5 spent, ceiling 10 → 15 > 10, refused
    const out = await voice.transcribe(req());
    expect(cloud.calls).toBe(0);
    expect(out).toMatchObject({ ok: true, via: "on-device", text: "device text" });
    if (out.ok) expect(out.notice).toBe(VOICE_REPLIES.hinglish.cap_switched);
  });

  it("the cost sum over several calls stays under the cap and then stops cloud use", async () => {
    const cloud = fake("cloud", tr("x", 7));
    const device = fake("on-device", tr("y"));
    const { voice, cap } = setup({ cloud, onDevice: device, cloudEnabled: true, cloudCeilingPaise: 10 }, 20);
    const vias: string[] = [];
    for (let i = 0; i < 4; i++) {
      const out = await voice.transcribe(req());
      if (out.ok) vias.push(out.via);
    }
    // 7 → 14 spent. Next call needs 14 + 10 = 24 > 20, so cloud stops after two calls.
    expect(vias).toEqual(["cloud", "cloud", "on-device", "on-device"]);
    expect(cap.spentOn("shop-1", "2026-11-29")).toBe(14);
    expect(cloud.calls).toBe(2);
  });

  it("a cloud error falls back to on-device", async () => {
    const cloud = fake("cloud", new SpeechError("provider", "500"));
    const device = fake("on-device", tr("fallback text"));
    const { voice } = setup({ cloud, onDevice: device, cloudEnabled: true });
    const out = await voice.transcribe(req());
    expect(out).toMatchObject({ ok: true, via: "on-device", text: "fallback text" });
  });
});

describe("VoiceInput: failure paths", () => {
  it("no network on cloud and on-device → 'offline', with the typing message", async () => {
    const cloud = fake("cloud", new SpeechError("offline", "no net"));
    const device = fake("on-device", new SpeechError("offline", "no net"));
    const { voice } = setup({ cloud, onDevice: device, cloudEnabled: true });
    const out = await voice.transcribe(req({ lang: "hinglish" }));
    expect(out).toEqual({ ok: false, reason: "offline", message: VOICE_REPLIES.hinglish.offline_type });
  });

  it("silence (empty or whitespace transcript) → 'silence', nothing to write", async () => {
    const device = fake("on-device", tr("   \n "));
    const { voice } = setup({ onDevice: device });
    const out = await voice.transcribe(req());
    expect(out).toEqual({ ok: false, reason: "silence", message: VOICE_REPLIES.hinglish.say_again });
  });

  it("silence still records the cost of a cloud call that returned nothing", async () => {
    const cloud = fake("cloud", tr("", 3));
    const { voice, cap } = setup({ cloud, cloudEnabled: true });
    const out = await voice.transcribe(req());
    expect(out.ok).toBe(false);
    expect(cap.spentOn("shop-1", "2026-11-29")).toBe(3);
  });

  it("no provider at all → 'unsupported' (type instead)", async () => {
    const { voice } = setup({});
    const out = await voice.transcribe(req({ lang: "en" }));
    expect(out).toEqual({ ok: false, reason: "unsupported", message: VOICE_REPLIES.en.type_instead });
  });

  it("on-device unsupported → 'unsupported'", async () => {
    const device = fake("on-device", new SpeechError("unsupported", "no recogniser"));
    const { voice } = setup({ onDevice: device });
    expect(await voice.transcribe(req())).toMatchObject({ ok: false, reason: "unsupported" });
  });

  it("an unexpected error from a provider → 'provider'", async () => {
    const device = fake("on-device", new SpeechError("provider", "boom"));
    const { voice } = setup({ onDevice: device });
    expect(await voice.transcribe(req())).toMatchObject({ ok: false, reason: "provider" });
  });
});

describe("VoiceInput: low confidence feeds the Pakka? rule", () => {
  it("confidence below the threshold is flagged low", async () => {
    const device = fake("on-device", tr("dedh sau udhaar", 0, 0.5));
    const { voice } = setup({ onDevice: device, lowConfidenceBelow: 0.7 });
    expect(await voice.transcribe(req())).toMatchObject({ ok: true, low: true });
  });

  it("confidence at or above the threshold is not low", async () => {
    const device = fake("on-device", tr("atta do kilo", 0, 0.7));
    const { voice } = setup({ onDevice: device, lowConfidenceBelow: 0.7 });
    expect(await voice.transcribe(req())).toMatchObject({ ok: true, low: false });
  });

  it("unknown confidence (null) is not flagged low", async () => {
    const device = fake("on-device", tr("atta do kilo", 0, null));
    const { voice } = setup({ onDevice: device });
    expect(await voice.transcribe(req())).toMatchObject({ ok: true, low: false });
  });

  it("withVoiceConfidence sets confidence 'low' on sale and payment only", () => {
    const sale: Command = { intent: "sale", customer: "Ramesh", items: [], amountPaise: 5000, credit: true, confidence: "high" } as Command;
    expect(withVoiceConfidence(sale, true)).toMatchObject({ confidence: "low" });
    expect(withVoiceConfidence(sale, false)).toBe(sale);
    const other = { intent: "undo" } as unknown as Command;
    expect(withVoiceConfidence(other, true)).toBe(other);
  });
});

describe("VoiceInput: hints and audio handling", () => {
  it("passes hint terms and the speech language to the provider", async () => {
    const device = fake("on-device", tr("ok"));
    const { voice } = setup({ onDevice: device });
    await voice.transcribe(req({ lang: "hi", hintTerms: ["Ramesh", "atta"] }));
    expect(device.seen[0].opts).toEqual({ lang: "hi", hintTerms: ["Ramesh", "atta"] });
  });

  it("the outcome carries no audio: only text, flags, cost and the provider name", async () => {
    const device = fake("on-device", tr("ok"));
    const { voice } = setup({ onDevice: device });
    const out = await voice.transcribe(req({ audio: new Blob(["raw"]) }));
    expect(Object.keys(out).sort()).toEqual(["costPaise", "low", "notice", "ok", "text", "via"].sort());
  });

  it("voice source files hold no storage, network or key access", () => {
    const dir = join(__dirname);
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    const banned = /localStorage|sessionStorage|indexedDB|\bfetch\(|process\.env|apiKey|API_KEY|writeFile/;
    for (const f of files) {
      expect(readFileSync(join(dir, f), "utf8"), f).not.toMatch(banned);
    }
  });
});

describe("voice replies", () => {
  const LANGS: Lang[] = ["hi", "hinglish", "en"];
  const FORBIDDEN = /\b(submitted|filed|approved|guaranteed|loan)\b/i;
  it("every key exists in all three languages and uses no forbidden word", () => {
    const keys = Object.keys(VOICE_REPLIES.en).sort();
    for (const lang of LANGS) {
      expect(Object.keys(VOICE_REPLIES[lang]).sort(), lang).toEqual(keys);
      for (const [k, v] of Object.entries(VOICE_REPLIES[lang])) expect(v, `${lang}.${k}`).not.toMatch(FORBIDDEN);
    }
  });
});

describe("BrowserSpeechProvider", () => {
  it("returns the recogniser's transcript with zero cost", async () => {
    const p = new BrowserSpeechProvider(async () => ({ text: "atta do", confidence: 0.8 }));
    expect(await p.transcribe(null, { lang: "hi", hintTerms: [] })).toEqual({ text: "atta do", confidence: 0.8, costPaise: 0 });
  });

  it("no recogniser in this browser → 'unsupported'", async () => {
    const p = new BrowserSpeechProvider(null);
    await expect(p.transcribe(null, { lang: "en", hintTerms: [] })).rejects.toMatchObject({ kind: "unsupported" });
  });

  it("an error that is not a SpeechError becomes 'provider'", async () => {
    const p = new BrowserSpeechProvider(async () => {
      throw new Error("internal");
    });
    await expect(p.transcribe(null, { lang: "en", hintTerms: [] })).rejects.toMatchObject({ kind: "provider" });
  });
});
