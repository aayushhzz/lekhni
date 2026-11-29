// Neural & fallback Text-to-Speech engine for Lekhni.
// Lazily loads @diffusionstudio/vits-web (Piper WASM) so the home screen bundle stays under 150 kB gzipped.
// Browser-safe: works cleanly in headless Node tests without DOM globals.
import type { Lang } from "../engine/types";
import { normalizeForSpeech } from "./normalizeForSpeech";

export type TtsMode = "neural" | "edge-tts" | "edge-server" | "local-server" | "browser";
export type TtsState = "idle" | "loading" | "speaking" | "error";

export interface TtsConfig {
  mode: TtsMode;
  voiceId?: string;
  serverUrl?: string;
  edgeVoice?: string;
  serverTimeoutMs?: number;
}

export interface TtsCallbacks {
  onState?: (s: TtsState, detail?: string) => void;
}

interface VitsModule {
  predict: (
    config: { text: string; voiceId: string },
    callback?: (progress: { url: string; total: number; loaded: number }) => void,
  ) => Promise<Blob>;
  PATH_MAP?: Record<string, string>;
  HF_BASE?: string;
}

interface AudioLike {
  src: string;
  currentTime?: number;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  play(): Promise<void> | void;
  pause(): void;
}

type AudioConstructor = new (src?: string) => AudioLike;

interface UtteranceLike {
  lang: string;
  rate: number;
  voice: unknown;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((ev?: unknown) => void) | null;
}

interface SpeechVoiceLike {
  lang: string;
}

interface SpeechSynthLike {
  getVoices?: () => SpeechVoiceLike[];
  speak: (utterance: UtteranceLike) => void;
  cancel: () => void;
}

export interface TtsDependencies {
  loadVits?: () => Promise<VitsModule>;
  fetchFn?: typeof fetch;
  createAudio?: (url: string) => AudioLike;
}

export const DEFAULT_VOICE_ID = "hi_IN-rohan-medium";
export const DEFAULT_SERVER_URL = "http://localhost:5000";
export const DEFAULT_EDGE_TTS_URL = "http://127.0.0.1:5055/tts";
export const DEFAULT_EDGE_TIMEOUT_MS = 4500;
export const EDGE_VOICES: Record<Lang, string> = {
  hi: "hi-IN-SwaraNeural",
  hinglish: "hi-IN-SwaraNeural",
  en: "en-IN-NeerjaExpressiveNeural",
};
const MAX_CACHE_ENTRIES = 32;
const RHASSPY_PIPER_BASE = "https://huggingface.co/rhasspy/piper-voices/resolve/main";
const DEVANAGARI_RE = /[\u0900-\u097F]/;
const EDGE_VOICE_RE = /^[a-z]{2,3}-[A-Z]{2}-[A-Za-z0-9-]+$/;

function isEdgeMode(mode: TtsMode): boolean {
  return mode === "edge-tts" || mode === "edge-server";
}

/** Picks the studio Edge neural voice from Devanagari script, language, or an explicit Edge voice ID. */
export function resolveEdgeVoice(text: string, lang: Lang, configuredVoice?: string): string {
  if (configuredVoice && EDGE_VOICE_RE.test(configuredVoice)) return configuredVoice;
  if (DEVANAGARI_RE.test(text) || lang === "hi" || lang === "hinglish") {
    return EDGE_VOICES.hi;
  }
  return EDGE_VOICES.en;
}

function fetchWithSignal(
  http: typeof fetch,
  url: string,
  init: RequestInit,
  signal: AbortSignal,
): Promise<Response> {
  if (signal.aborted) return Promise.reject(new Error("Aborted"));
  const req = http(url, { ...init, signal });
  return new Promise<Response>((resolve, reject) => {
    const onAbort = () => reject(new Error("Aborted"));
    signal.addEventListener("abort", onAbort, { once: true });
    req.then(
      (res) => {
        signal.removeEventListener("abort", onAbort);
        resolve(res);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}

function resolveFetch(injected?: typeof fetch): typeof fetch | undefined {
  if (injected) return injected;
  const candidate = (globalThis as { fetch?: typeof fetch }).fetch;
  return typeof candidate === "function" ? candidate : undefined;
}

function getWindowObj(): Record<string, unknown> | undefined {
  if (typeof window !== "undefined") return window as unknown as Record<string, unknown>;
  const g = globalThis as unknown as { window?: Record<string, unknown> };
  return g.window;
}

function resolveSpeechApi(): { synth: SpeechSynthLike; Utterance: new (text: string) => UtteranceLike } | null {
  const win = getWindowObj();
  const g = globalThis as unknown as Record<string, unknown>;
  const synth = (win?.speechSynthesis ?? g.speechSynthesis) as SpeechSynthLike | undefined;
  const Utterance = (win?.SpeechSynthesisUtterance ?? g.SpeechSynthesisUtterance) as
    | (new (text: string) => UtteranceLike)
    | undefined;
  if (!synth || typeof synth.speak !== "function" || typeof Utterance !== "function") return null;
  return { synth, Utterance };
}

function resolveAudioCtor(): AudioConstructor | undefined {
  const win = getWindowObj();
  const g = globalThis as unknown as Record<string, unknown>;
  const Ctor = (win?.Audio ?? g.Audio) as AudioConstructor | undefined;
  return typeof Ctor === "function" ? Ctor : undefined;
}

function derivePiperModelPath(voiceId: string): string | null {
  const m = /^([a-z]{2})_([A-Z]{2})-([a-z0-9_]+)-(x_low|low|medium|high)$/.exec(voiceId);
  if (!m) return null;
  const [, langPart, region, speaker, quality] = m;
  return `${langPart}/${langPart}_${region}/${speaker}/${quality}/${voiceId}.onnx`;
}

async function hasOpfsFile(dir: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
}

function safeExport<T>(mod: unknown, key: string): T | undefined {
  if (!mod || typeof mod !== "object") return undefined;
  try {
    if (!Object.prototype.hasOwnProperty.call(mod, key)) return undefined;
    return (mod as Record<string, T>)[key];
  } catch {
    return undefined;
  }
}

function hasOpfsSupport(): boolean {
  const storage = (globalThis as { navigator?: { storage?: { getDirectory?: unknown } } }).navigator?.storage;
  return typeof storage?.getDirectory === "function";
}

async function ensurePiperModelInOpfs(
  vits: VitsModule,
  voiceId: string,
  http: typeof fetch | undefined,
  signal: AbortSignal,
  onProgress?: (loaded: number, total: number) => void,
): Promise<void> {
  const pathMap = safeExport<Record<string, string>>(vits, "PATH_MAP");
  if (!pathMap || voiceId in pathMap) return;
  const relPath = derivePiperModelPath(voiceId);
  if (!relPath) return;

  if (!hasOpfsSupport() || !http) {
    pathMap[voiceId] = relPath;
    return;
  }

  const root = await (globalThis as unknown as { navigator: { storage: { getDirectory(): Promise<FileSystemDirectoryHandle> } } })
    .navigator.storage.getDirectory();
  const piperDir = await root.getDirectoryHandle("piper", { create: true });

  const files: { name: string; url: string; track: boolean }[] = [
    { name: `${voiceId}.onnx.json`, url: `${RHASSPY_PIPER_BASE}/${relPath}.json`, track: false },
    { name: `${voiceId}.onnx`, url: `${RHASSPY_PIPER_BASE}/${relPath}`, track: true },
  ];

  for (const file of files) {
    if (signal.aborted) return;
    if (await hasOpfsFile(piperDir, file.name)) continue;

    const res = await http(file.url, { signal });
    if (!res.ok) throw new Error(`Failed to fetch Piper voice file (${res.status}): ${file.name}`);

    const total = Number(res.headers.get("Content-Length") ?? 0);
    let blob: Blob;
    if (file.track && res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let loaded = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (signal.aborted) return;
        chunks.push(value);
        loaded += value.byteLength;
        onProgress?.(loaded, total);
      }
      blob = new Blob(chunks as BlobPart[], { type: res.headers.get("Content-Type") ?? undefined });
    } else {
      blob = await res.blob();
    }

    if (signal.aborted) return;
    const handle = await piperDir.getFileHandle(file.name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
  }

  pathMap[voiceId] = relPath;
}

export class NeuralTtsEngine {
  private config: {
    mode: TtsMode;
    voiceId: string;
    serverUrl: string;
    edgeVoice?: string;
    serverTimeoutMs: number;
  };
  private hasExplicitServerUrl: boolean;
  private readonly deps: TtsDependencies;
  private readonly cache = new Map<string, Blob>();
  private runId = 0;
  private activeAudio: AudioLike | null = null;
  private activeCleanup: (() => void) | null = null;
  private activeAbort: AbortController | null = null;
  private activeOnState: ((s: TtsState, detail?: string) => void) | null = null;

  constructor(config: Partial<TtsConfig> = {}, deps: TtsDependencies = {}) {
    const mode = config.mode ?? "neural";
    this.hasExplicitServerUrl = typeof config.serverUrl === "string" && config.serverUrl.trim() !== "";
    this.config = {
      mode,
      voiceId: config.voiceId ?? DEFAULT_VOICE_ID,
      serverUrl: config.serverUrl ?? (isEdgeMode(mode) ? DEFAULT_EDGE_TTS_URL : DEFAULT_SERVER_URL),
      edgeVoice: config.edgeVoice,
      serverTimeoutMs: config.serverTimeoutMs ?? DEFAULT_EDGE_TIMEOUT_MS,
    };
    this.deps = deps;
  }

  get cacheSize(): number {
    return this.cache.size;
  }

  configure(next: Partial<TtsConfig>): void {
    if (next.serverUrl !== undefined) {
      this.hasExplicitServerUrl = typeof next.serverUrl === "string" && next.serverUrl.trim() !== "";
    }
    const mode = next.mode ?? this.config.mode;
    const serverUrl =
      next.serverUrl !== undefined
        ? next.serverUrl
        : this.hasExplicitServerUrl
          ? this.config.serverUrl
          : isEdgeMode(mode)
            ? DEFAULT_EDGE_TTS_URL
            : DEFAULT_SERVER_URL;
    this.config = {
      mode,
      voiceId: next.voiceId ?? this.config.voiceId,
      serverUrl,
      edgeVoice: next.edgeVoice !== undefined ? next.edgeVoice : this.config.edgeVoice,
      serverTimeoutMs: next.serverTimeoutMs ?? this.config.serverTimeoutMs,
    };
  }

  clearCache(): void {
    this.cache.clear();
  }

  /** Immediately cancels any playing audio, pending synthesis/fetch, and browser speechSynthesis. */
  stop(): void {
    this.runId += 1;

    if (this.activeAbort) {
      try {
        this.activeAbort.abort();
      } catch {
        /* ignore abort failures */
      }
      this.activeAbort = null;
    }

    if (this.activeAudio) {
      const audio = this.activeAudio;
      this.activeAudio = null;
      audio.onended = null;
      audio.onerror = null;
      try {
        audio.pause();
        if (typeof audio.currentTime === "number") audio.currentTime = 0;
        audio.src = "";
      } catch {
        /* ignore audio teardown failures */
      }
    }

    if (this.activeCleanup) {
      const cleanup = this.activeCleanup;
      this.activeCleanup = null;
      cleanup();
    }

    const speech = resolveSpeechApi();
    if (speech) {
      try {
        speech.synth.cancel();
      } catch {
        /* ignore speechSynthesis cancel errors */
      }
    }

    if (this.activeOnState) {
      const cb = this.activeOnState;
      this.activeOnState = null;
      cb("idle");
    }
  }

  async speak(text: string, lang: Lang, callbacks?: TtsCallbacks): Promise<void> {
    this.stop();
    const myRun = this.runId;
    const onState = callbacks?.onState;
    this.activeOnState = onState ?? null;

    const spoken = normalizeForSpeech(text, lang);
    if (!spoken) {
      this.emitIdle(myRun, onState);
      return;
    }

    if (this.config.mode === "browser") {
      this.speakBrowser(spoken, lang, myRun, onState);
      return;
    }

    if (this.config.mode === "local-server") {
      await this.speakLocalServer(spoken, lang, myRun, onState);
      return;
    }

    if (isEdgeMode(this.config.mode) || (this.config.mode === "neural" && this.hasExplicitServerUrl)) {
      await this.speakEdgeServer(spoken, lang, myRun, onState);
      return;
    }

    await this.speakNeural(spoken, lang, myRun, onState);
  }

  private emitState(myRun: number, onState: ((s: TtsState, detail?: string) => void) | undefined, state: TtsState, detail?: string): void {
    if (myRun !== this.runId || !onState) return;
    onState(state, detail);
  }

  private emitIdle(myRun: number, onState: ((s: TtsState, detail?: string) => void) | undefined): void {
    if (myRun !== this.runId) return;
    this.activeOnState = null;
    onState?.("idle");
  }

  private emitError(myRun: number, onState: ((s: TtsState, detail?: string) => void) | undefined, detail: string): void {
    if (myRun !== this.runId) return;
    this.activeOnState = null;
    onState?.("error", detail);
  }

  private getCached(key: string): Blob | undefined {
    const hit = this.cache.get(key);
    if (!hit) return undefined;
    // Refresh recency for LRU ordering
    this.cache.delete(key);
    this.cache.set(key, hit);
    return hit;
  }

  private setCached(key: string, wav: Blob): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(key, wav);
  }

  private async loadVitsModule(): Promise<VitsModule> {
    if (this.deps.loadVits) return this.deps.loadVits();
    const mod = await import("@diffusionstudio/vits-web");
    return mod as unknown as VitsModule;
  }

  private async speakEdgeServer(
    spoken: string,
    lang: Lang,
    myRun: number,
    onState: ((s: TtsState, detail?: string) => void) | undefined,
  ): Promise<void> {
    const edgeVoice = resolveEdgeVoice(spoken, lang, this.config.edgeVoice ?? this.config.voiceId);
    const cacheKey = `edge:${edgeVoice}\0${spoken}`;
    const cached = this.getCached(cacheKey);

    if (cached) {
      try {
        await this.playAudioBlob(cached, myRun, onState);
        return;
      } catch {
        if (myRun !== this.runId) return;
        this.speakBrowser(spoken, lang, myRun, onState);
        return;
      }
    }

    const http = resolveFetch(this.deps.fetchFn);
    if (!http) {
      await this.speakNeural(spoken, lang, myRun, onState);
      return;
    }

    const abort = new AbortController();
    this.activeAbort = abort;
    this.emitState(myRun, onState, "loading");

    const timeoutMs = this.config.serverTimeoutMs;
    const timer = timeoutMs > 0 ? setTimeout(() => abort.abort(), timeoutMs) : null;

    try {
      const res = await fetchWithSignal(
        http,
        this.config.serverUrl,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: spoken, lang, voice: edgeVoice }),
        },
        abort.signal,
      );
      if (myRun !== this.runId) return;
      if (!res.ok) throw new Error(`Edge TTS server returned ${res.status}`);

      const blob = await res.blob();
      if (myRun !== this.runId) return;
      if (!blob || typeof blob.size !== "number" || blob.size === 0) {
        throw new Error("Edge TTS server returned empty audio");
      }

      if (timer !== null) clearTimeout(timer);
      if (this.activeAbort === abort) this.activeAbort = null;
      this.setCached(cacheKey, blob);
      await this.playAudioBlob(blob, myRun, onState);
    } catch {
      if (timer !== null) clearTimeout(timer);
      if (this.activeAbort === abort) this.activeAbort = null;
      if (myRun !== this.runId) return;
      await this.speakNeural(spoken, lang, myRun, onState, true);
    }
  }

  private async speakNeural(
    spoken: string,
    lang: Lang,
    myRun: number,
    onState: ((s: TtsState, detail?: string) => void) | undefined,
    alreadyLoading = false,
  ): Promise<void> {
    const voiceId = this.config.voiceId;
    const cacheKey = `${voiceId}\0${spoken}`;
    const cached = this.getCached(cacheKey);

    if (cached) {
      try {
        await this.playAudioBlob(cached, myRun, onState);
        return;
      } catch {
        if (myRun !== this.runId) return;
        this.speakBrowser(spoken, lang, myRun, onState);
        return;
      }
    }

    const abort = new AbortController();
    this.activeAbort = abort;
    if (!alreadyLoading) this.emitState(myRun, onState, "loading");

    try {
      const vits = await this.loadVitsModule();
      if (myRun !== this.runId) return;

      // The real @diffusionstudio/vits-web bundle requires browser OPFS; fail fast in headless/unsupported envs.
      if (typeof safeExport<string>(vits, "HF_BASE") === "string" && !hasOpfsSupport()) {
        throw new Error("OPFS unavailable for neural TTS");
      }

      const http = resolveFetch(this.deps.fetchFn);
      await ensurePiperModelInOpfs(vits, voiceId, http, abort.signal, (loaded, total) => {
        if (total > 0) {
          this.emitState(myRun, onState, "loading", `${Math.round((loaded * 100) / total)}%`);
        }
      });
      if (myRun !== this.runId) return;

      const wav = await vits.predict({ text: spoken, voiceId }, (p) => {
        if (p.total > 0) {
          this.emitState(myRun, onState, "loading", `${Math.round((p.loaded * 100) / p.total)}%`);
        }
      });
      if (myRun !== this.runId) return;
      if (!wav || typeof wav.size !== "number" || wav.size === 0) {
        throw new Error("Neural TTS returned an empty audio blob");
      }

      this.setCached(cacheKey, wav);
      if (this.activeAbort === abort) this.activeAbort = null;
      await this.playAudioBlob(wav, myRun, onState);
    } catch (err) {
      if (this.activeAbort === abort) this.activeAbort = null;
      if (myRun !== this.runId) return;
      const reason = err instanceof Error ? err.message : String(err);
      this.speakBrowser(spoken, lang, myRun, onState, reason);
    }
  }

  private async speakLocalServer(
    spoken: string,
    lang: Lang,
    myRun: number,
    onState: ((s: TtsState, detail?: string) => void) | undefined,
  ): Promise<void> {
    const http = resolveFetch(this.deps.fetchFn);
    if (!http) {
      this.speakBrowser(spoken, lang, myRun, onState);
      return;
    }

    const abort = new AbortController();
    this.activeAbort = abort;
    this.emitState(myRun, onState, "loading");

    try {
      const res = await http(this.config.serverUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: spoken, voice: this.config.voiceId }),
        signal: abort.signal,
      });
      if (myRun !== this.runId) return;
      if (!res.ok) throw new Error(`Local TTS server returned ${res.status}`);

      const blob = await res.blob();
      if (myRun !== this.runId) return;
      if (!blob || typeof blob.size !== "number" || blob.size === 0) {
        throw new Error("Local TTS server returned empty audio");
      }

      if (this.activeAbort === abort) this.activeAbort = null;
      await this.playAudioBlob(blob, myRun, onState);
    } catch (err) {
      if (this.activeAbort === abort) this.activeAbort = null;
      if (myRun !== this.runId) return;
      const reason = err instanceof Error ? err.message : String(err);
      this.speakBrowser(spoken, lang, myRun, onState, reason);
    }
  }

  private async playAudioBlob(
    blob: Blob,
    myRun: number,
    onState: ((s: TtsState, detail?: string) => void) | undefined,
  ): Promise<void> {
    if (myRun !== this.runId) return;

    const urlApi = typeof URL !== "undefined" ? URL : undefined;
    if (!urlApi || typeof urlApi.createObjectURL !== "function") {
      throw new Error("Object URL API unavailable");
    }

    const createAudio = this.deps.createAudio;
    const AudioCtor = createAudio ? undefined : resolveAudioCtor();
    if (!createAudio && !AudioCtor) {
      throw new Error("Audio element unavailable");
    }

    const objectUrl = urlApi.createObjectURL(blob);
    let revoked = false;
    const cleanup = () => {
      if (revoked) return;
      revoked = true;
      if (this.activeCleanup === cleanup) this.activeCleanup = null;
      try {
        urlApi.revokeObjectURL(objectUrl);
      } catch {
        /* ignore revoke errors */
      }
    };

    let audio: AudioLike;
    try {
      audio = createAudio ? createAudio(objectUrl) : new AudioCtor!(objectUrl);
      if (!audio.src) audio.src = objectUrl;
    } catch (err) {
      cleanup();
      throw err;
    }

    this.activeAudio = audio;
    this.activeCleanup = cleanup;

    let finished = false;
    audio.onended = () => {
      finished = true;
      if (this.activeAudio === audio) this.activeAudio = null;
      cleanup();
      this.emitIdle(myRun, onState);
    };
    audio.onerror = () => {
      finished = true;
      if (this.activeAudio === audio) this.activeAudio = null;
      cleanup();
      this.emitError(myRun, onState, "Audio playback failed");
    };

    // Emit speaking before calling play() so synchronous test mocks preserve loading -> speaking -> idle order
    this.emitState(myRun, onState, "speaking");
    try {
      const result = audio.play();
      if (result && typeof (result as Promise<unknown>).then === "function") {
        await result;
      }
      if (myRun !== this.runId && !finished) {
        if (this.activeAudio === audio) this.activeAudio = null;
        try {
          audio.pause();
        } catch {
          /* ignore */
        }
        cleanup();
      }
    } catch (err) {
      if (this.activeAudio === audio) this.activeAudio = null;
      audio.onended = null;
      audio.onerror = null;
      cleanup();
      if (myRun !== this.runId) return;
      throw err;
    }
  }

  private speakBrowser(
    spoken: string,
    lang: Lang,
    myRun: number,
    onState: ((s: TtsState, detail?: string) => void) | undefined,
    fallbackReason?: string,
  ): void {
    if (myRun !== this.runId) return;
    const speech = resolveSpeechApi();
    if (!speech) {
      this.emitError(
        myRun,
        onState,
        fallbackReason ? `Browser speech synthesis unavailable (${fallbackReason})` : "Browser speech synthesis unavailable",
      );
      return;
    }

    try {
      speech.synth.cancel();
      const utterance = new speech.Utterance(spoken);
      utterance.lang = lang === "en" ? "en-IN" : "hi-IN";
      utterance.rate = 1.02;

      const voices = speech.synth.getVoices?.() ?? [];
      const target = lang === "en" ? "en-in" : "hi-in";
      const prefix = lang === "en" ? "en" : "hi";
      const picked =
        voices.find((v) => v.lang.toLowerCase() === target) ??
        voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ??
        null;
      if (picked) utterance.voice = picked;

      let started = false;
      let ended = false;
      utterance.onstart = () => {
        if (myRun !== this.runId || started) return;
        started = true;
        this.emitState(myRun, onState, "speaking");
      };
      utterance.onend = () => {
        ended = true;
        this.emitIdle(myRun, onState);
      };
      utterance.onerror = () => {
        ended = true;
        this.emitError(myRun, onState, "Browser speech synthesis failed");
      };

      speech.synth.speak(utterance);
      if (!started && !ended && myRun === this.runId) {
        started = true;
        this.emitState(myRun, onState, "speaking");
      }
    } catch (err) {
      if (myRun !== this.runId) return;
      const msg = err instanceof Error ? err.message : "Browser speech synthesis failed";
      this.emitError(myRun, onState, msg);
    }
  }
}
