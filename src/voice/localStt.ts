// K06 §1, §8. On-device speech to text with one local Whisper model (Hindi and English). The model files are
// our own static assets under public/models and public/ort. No runtime call goes to a third-party host.
// The model loads lazily on the first mic press. Load failure is a typed SpeechError, so typing still works.
import type { Lang } from "../engine/types";
import { SpeechError, type SpeechProvider, type Transcript, type TranscribeOpts } from "./types";
import { decodeWav } from "./wav";

// Oriserve Whisper-Hindi2Hinglish-Swift (Whisper-base fine-tune for Hindi and romanized Hinglish), ONNX q8 build
// by Hirecentive-D3l, Apache-2.0. Chosen over whisper-tiny after a Hindi sample test (see specs/K06 §8).
export const LOCAL_STT_MODEL = "Hirecentive-D3l/Whisper-Hindi2Hinglish-Swift-ONNX";
/** Approximate download size of the quantized encoder and decoder. */
export const LOCAL_STT_SIZE_MB = 102;
export const LOCAL_STT_MODEL_PATH = "/models/";
export const LOCAL_STT_ORT_PATH = "/ort/";

const DEC = "onnx/decoder_model_merged_quantized.onnx";
/** Files over the 25 MiB Cloudflare asset limit, stored as parts (public/...) and joined in order at load. */
export const SPLIT_FILES: Record<string, string[]> = {
  [DEC]: [0, 1, 2, 3].map((i) => `${DEC}.part${i}`),
};
/** ONNX Runtime's WASM binary, joined in memory and handed to the runtime (it is over the asset limit). */
// Must be the build that matches ort-wasm-simd-threaded.asyncify.mjs, which the runtime imports.
export const ORT_WASM_PARTS = [
  "ort-wasm-simd-threaded.asyncify.wasm.part0",
  "ort-wasm-simd-threaded.asyncify.wasm.part1",
];

export type FetchLike = typeof fetch;

export interface LoadProgress {
  /** 0..100 while a file downloads, null when unknown. */
  percent: number | null;
}

export type AsrFn = (audio: Float32Array, opts: { language: string; task: string }) => Promise<{ text: string }>;
export type LoadAsr = (onProgress: (p: LoadProgress) => void) => Promise<AsrFn>;

async function joinParts(urls: string[], f: FetchLike): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (const url of urls) {
    const r = await f(url);
    if (!r.ok) throw new SpeechError("unsupported", `local model file missing (${r.status})`);
    const b = new Uint8Array(await r.arrayBuffer());
    chunks.push(b);
    total += b.length;
  }
  const out = new Uint8Array(new ArrayBuffer(total));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Wraps fetch so that a split model file is served as one joined response. Other URLs pass through unchanged. */
export function withSplitFiles(base: FetchLike): FetchLike {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const key = Object.keys(SPLIT_FILES).find((k) => url.endsWith("/" + k));
    if (!key) return base(input, init);
    const dir = url.slice(0, url.length - key.length);
    const bytes = await joinParts(SPLIT_FILES[key].map((p) => dir + p), base);
    return new Response(bytes, { status: 200, headers: { "content-type": "application/octet-stream" } });
  }) as FetchLike;
}

/** Browser loader: sets the runtime paths, joins the ORT binary, and builds the Whisper pipeline from our own files. */
export function browserLoader(): LoadAsr {
  return async (onProgress) => {
    const tf = (await import("@huggingface/transformers")) as unknown as TransformersLike;
    const env = tf.env;
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.localModelPath = LOCAL_STT_MODEL_PATH;
    const baseFetch = globalThis.fetch.bind(globalThis);
    env.fetch = withSplitFiles(baseFetch);
    env.backends.onnx.wasm.numThreads = 1;
    // Load ORT's .mjs glue as a Blob URL so Vite dev doesn't block dynamic import() from /public/ort/.
    const mjsBytes = await joinParts([`${LOCAL_STT_ORT_PATH}ort-wasm-simd-threaded.asyncify.mjs`], baseFetch);
    const mjsUrl = URL.createObjectURL(new Blob([mjsBytes], { type: "text/javascript" }));
    env.backends.onnx.wasm.wasmPaths = { mjs: mjsUrl };
    const wasm = await joinParts(ORT_WASM_PARTS.map((p) => LOCAL_STT_ORT_PATH + p), baseFetch);
    env.backends.onnx.wasm.wasmBinary = wasm.buffer as ArrayBuffer;
    const pipe = await tf.pipeline("automatic-speech-recognition", LOCAL_STT_MODEL, {
      dtype: "q8",
      device: "wasm",
      progress_callback: (p: { status: string; progress?: number }) => {
        if (p.status === "progress") onProgress({ percent: Math.round(p.progress ?? 0) });
      },
    });
    return (audio, opts) => pipe(audio, opts) as Promise<{ text: string }>;
  };
}

/** Node loader for the sample check. `modelRoot` holds the model folder with whole (already joined) files. */
export function nodeLoader(modelRoot: string): LoadAsr {
  return async () => {
    const tf = (await import("@huggingface/transformers")) as unknown as TransformersLike;
    tf.env.allowRemoteModels = false;
    tf.env.allowLocalModels = true;
    tf.env.localModelPath = modelRoot;
    const pipe = await tf.pipeline("automatic-speech-recognition", LOCAL_STT_MODEL, { dtype: "q8", device: "cpu" });
    return (audio, opts) => pipe(audio, opts) as Promise<{ text: string }>;
  };
}

interface TransformersLike {
  env: {
    allowRemoteModels: boolean;
    allowLocalModels: boolean;
    localModelPath: string;
    fetch: FetchLike;
    backends: { onnx: { wasm: { numThreads: number; wasmPaths: string | { mjs?: string; wasm?: string }; wasmBinary: ArrayBuffer } } };
  };
  pipeline(task: string, model: string, opts: Record<string, unknown>): Promise<AsrFn>;
}

/** True when PCM audio contains non-silence energy above `minRms`. */
export function hasSpeechEnergy(pcm: Float32Array, minRms = 0.005): boolean {
  if (pcm.length === 0) return false;
  let sumSq = 0;
  for (let i = 0; i < pcm.length; i++) sumSq += pcm[i] * pcm[i];
  return Math.sqrt(sumSq / pcm.length) >= minRms;
}

/** True when Whisper output looks like a silence hallucination (e.g. "hohohoho...", "thank you"). */
export function isWhisperHallucination(text: string): boolean {
  const clean = text.trim();
  if (!clean) return true;
  if (/(.)\1{8,}/i.test(clean)) return true;
  if (/([a-z\u0900-\u097f]{1,4})(?:\s*\1){5,}/i.test(clean)) return true;
  if (/^(?:thank you\.?|thanks for watching\.?|you\.?|bye\.?|subtitles by.*|\.+|…+)$/i.test(clean)) return true;
  return false;
}

/** Holds one loaded model. Loading happens once, on first use. A failed load can be retried on the next press. */
export class LocalStt {
  private asr: AsrFn | null = null;
  private loading: Promise<AsrFn> | null = null;

  constructor(private readonly loader: LoadAsr) {}

  get ready(): boolean {
    return this.asr !== null;
  }

  async ensureLoaded(onProgress: (p: LoadProgress) => void): Promise<void> {
    if (this.asr) return;
    if (!this.loading) {
      this.loading = this.loader(onProgress).then(
        (a) => {
          this.asr = a;
          return a;
        },
        (e: unknown) => {
          this.loading = null;
          const why = e instanceof Error ? e.message : "unknown";
          throw new SpeechError("unsupported", `local speech model failed to load: ${why}`);
        },
      );
    }
    await this.loading;
  }

  async transcribe(pcm: Float32Array, lang: Lang): Promise<string> {
    if (!this.asr) throw new SpeechError("unsupported", "local speech model is not loaded");
    if (!hasSpeechEnergy(pcm)) return "";
    // The model writes romanized Hinglish for Hindi input. English input stays English.
    const out = await this.asr(pcm, { language: lang === "en" ? "english" : "hindi", task: "transcribe" });
    const text = (out.text ?? "").trim();
    return isWhisperHallucination(text) ? "" : text;
  }
}

/** K06 §1 adapter: takes the WAV Blob from the mic, runs the local model, and returns the text. Costs nothing. */
export class LocalWhisperProvider implements SpeechProvider {
  readonly name = "local-whisper";

  constructor(private readonly stt: LocalStt) {}

  async transcribe(audio: Blob | null, opts: TranscribeOpts): Promise<Transcript> {
    if (!audio) throw new SpeechError("unsupported", "local speech needs recorded audio");
    const { pcm } = decodeWav(await audio.arrayBuffer());
    const text = await this.stt.transcribe(pcm, opts.lang);
    return { text, confidence: null, costPaise: 0 };
  }
}
