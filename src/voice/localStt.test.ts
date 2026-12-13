// K06 §8 flow with fakes: lazy load, transcript out, fallback on load failure, split files joined, no audio kept.
import { describe, expect, it } from "vitest";
import { hasSpeechEnergy, isWhisperHallucination, LocalStt, LocalWhisperProvider, SPLIT_FILES, withSplitFiles, type AsrFn, type LoadAsr } from "./localStt";
import { SpeechError } from "./types";
import { PcmBuffer, decodeWav, encodeWav, resampleLinear } from "./wav";

function fakeLoader(text: string, calls: { n: number }): LoadAsr {
  return async (onProgress) => {
    calls.n++;
    onProgress({ percent: 50 });
    const asr: AsrFn = async (audio) => ({ text: audio.length > 0 ? text : "" });
    return asr;
  };
}

describe("local speech flow", () => {
  it("loads lazily once, then transcribes a recorded WAV into text", async () => {
    const calls = { n: 0 };
    const stt = new LocalStt(fakeLoader("  do kilo cheeni  ", calls));
    expect(stt.ready).toBe(false);
    expect(calls.n).toBe(0); // nothing loads until the first mic press
    await stt.ensureLoaded(() => {});
    await stt.ensureLoaded(() => {});
    expect(calls.n).toBe(1);
    const wav = encodeWav(new Float32Array(1600).fill(0.1));
    const text = await new LocalWhisperProvider(stt).transcribe(wav, { lang: "hi", hintTerms: [] });
    expect(text).toEqual({ text: "do kilo cheeni", confidence: null, costPaise: 0 });
  });

  it("a failed load is a visible SpeechError and can be retried", async () => {
    let attempts = 0;
    const loader: LoadAsr = async () => {
      attempts++;
      if (attempts === 1) throw new Error("network down");
      return async () => ({ text: "ok" });
    };
    const stt = new LocalStt(loader);
    await expect(stt.ensureLoaded(() => {})).rejects.toBeInstanceOf(SpeechError);
    await stt.ensureLoaded(() => {});
    expect(stt.ready).toBe(true);
  });

  it("split model files are joined in order before they reach the runtime", async () => {
    const key = Object.keys(SPLIT_FILES)[0];
    const parts = SPLIT_FILES[key];
    const base = (async (url: string) => {
      const i = parts.findIndex((p) => url.endsWith(p));
      if (i < 0) return new Response("missing", { status: 404 });
      return new Response(new Uint8Array([i, i, i]), { status: 200 });
    }) as typeof fetch;
    const f = withSplitFiles(base);
    const r = await f(`/models/onnx-community/whisper-tiny/${key}`);
    const bytes = new Uint8Array(await r.arrayBuffer());
    expect(bytes.length).toBe(parts.length * 3);
    expect(Array.from(bytes.slice(0, 3))).toEqual([0, 0, 0]);
    expect(Array.from(bytes.slice(-3))).toEqual([parts.length - 1, parts.length - 1, parts.length - 1]);
  });

  it("other URLs pass through untouched", async () => {
    const seen: string[] = [];
    const base = (async (url: string) => {
      seen.push(url);
      return new Response("x", { status: 200 });
    }) as typeof fetch;
    await withSplitFiles(base)("/models/onnx-community/whisper-tiny/config.json");
    expect(seen).toEqual(["/models/onnx-community/whisper-tiny/config.json"]);
  });

  it("no audio is kept: the PCM buffer is empty after each take", () => {
    const buf = new PcmBuffer();
    buf.push(new Float32Array(800));
    buf.push(new Float32Array(800));
    expect(buf.take().length).toBe(1600);
    expect(buf.size).toBe(0);
    expect(buf.take().length).toBe(0);
  });

  it("WAV round-trips and resampling keeps the length ratio", async () => {
    const src = new Float32Array(4800);
    for (let i = 0; i < src.length; i++) src[i] = Math.sin(i / 10) * 0.5;
    const blob = encodeWav(src, 16000);
    const dec = decodeWav(await blob.arrayBuffer());
    expect(dec.rate).toBe(16000);
    expect(dec.pcm.length).toBe(src.length);
    expect(Math.abs(dec.pcm[100] - src[100])).toBeLessThan(0.001);
    expect(resampleLinear(src, 48000, 16000).length).toBe(1600);
  });

  it("filters out silence and Whisper hallucination loops", () => {
    expect(hasSpeechEnergy(new Float32Array(1600))).toBe(false);
    const loud = new Float32Array(1600).fill(0.05);
    expect(hasSpeechEnergy(loud)).toBe(true);
    expect(isWhisperHallucination("hohohohohohohohoho")).toBe(true);
    expect(isWhisperHallucination("thank you.")).toBe(true);
    expect(isWhisperHallucination("Sharma ji ko 2 kilo atta udhaar")).toBe(false);
  });
});
