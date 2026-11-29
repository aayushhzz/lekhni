import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeForSpeech } from "./normalizeForSpeech";
import { DEFAULT_EDGE_TTS_URL, NeuralTtsEngine, type TtsState } from "./tts";

function makeFakeAudioEnv() {
  const instances: Array<{
    src: string;
    currentTime: number;
    onended: (() => void) | null;
    onerror: (() => void) | null;
    play: ReturnType<typeof vi.fn>;
    pause: ReturnType<typeof vi.fn>;
  }> = [];

  class FakeAudio {
    src: string;
    currentTime = 0;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    play = vi.fn().mockResolvedValue(undefined);
    pause = vi.fn();

    constructor(src = "") {
      this.src = src;
      instances.push(this);
    }
  }

  let nextId = 0;
  const createdUrls: string[] = [];
  const revokedUrls: string[] = [];
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;

  URL.createObjectURL = vi.fn(() => {
    const url = `blob:lekhni-test/${++nextId}`;
    createdUrls.push(url);
    return url;
  });
  URL.revokeObjectURL = vi.fn((url: string) => {
    revokedUrls.push(url);
  });

  vi.stubGlobal("Audio", FakeAudio);

  return {
    instances,
    createdUrls,
    revokedUrls,
    restore() {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    },
  };
}

function makeFakeSpeechEnv(voices: Array<{ lang: string; name?: string }> = []) {
  const spoken: Array<{ text: string; lang: string; voice: unknown; rate: number; instance: FakeUtterance }> = [];
  const cancel = vi.fn();

  class FakeUtterance {
    lang = "";
    rate = 1;
    voice: unknown = null;
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    onerror: ((ev?: unknown) => void) | null = null;
    constructor(readonly text: string) {}
  }

  const speak = vi.fn((u: FakeUtterance) => {
    spoken.push({ text: u.text, lang: u.lang, voice: u.voice, rate: u.rate, instance: u });
    u.onstart?.();
  });

  vi.stubGlobal("window", {
    speechSynthesis: {
      getVoices: () => voices,
      speak,
      cancel,
    },
    SpeechSynthesisUtterance: FakeUtterance,
  });

  return { spoken, speak, cancel };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("normalizeForSpeech", () => {
  it("strips markdown and punctuation clutter", () => {
    expect(normalizeForSpeech("**Pakka?** _Likh diya_ ··· `ok`", "hinglish")).toBe("पक्का? लिख दिया ok");
    expect(normalizeForSpeech("*Hello* — world···", "en")).toBe("Hello, world");
  });

  it("expands Indian currency formats for hi and hinglish", () => {
    expect(normalizeForSpeech("₹1,20,000", "hi")).toBe("120000 रुपये");
    expect(normalizeForSpeech("₹120.50", "hinglish")).toBe("120 रुपये 50 पैसे");
    expect(normalizeForSpeech("₹120.05", "hi")).toBe("120 रुपये 5 पैसे");
    expect(normalizeForSpeech("₹1", "hi")).toBe("1 रुपया");
    expect(normalizeForSpeech("₹0.50", "hi")).toBe("50 पैसे");
    expect(normalizeForSpeech("-₹500", "hinglish")).toBe("माइनस 500 रुपये");
    expect(normalizeForSpeech("₹1,20,000, udhaar", "hinglish")).toBe("120000 रुपये, उधार");
  });

  it("expands kirana units in hi and hinglish without mangling regular words", () => {
    expect(normalizeForSpeech("2 kg atta, 500g cheeni, 1.5 l tel, 3 pc sabun, 2 packet namak", "hinglish")).toBe(
      "2 किलो आटा, 500 ग्राम चीनी, 1.5 लीटर तेल, 3 पीस साबुन, 2 पैकेट नमक",
    );
    expect(normalizeForSpeech("Unit? (kg, l ya pc)", "hinglish")).toBe("यूनिट? (किलो, लीटर या पीस)");
    // 'g' and 'l' inside names must not be expanded
    expect(normalizeForSpeech("Gopal aur Lalit", "hinglish")).toBe("Gopal और Lalit");
  });

  it("converts common Hinglish reply and kirana words to Devanagari", () => {
    const out = normalizeForSpeech(
      "*Pakka?* Ramesh (abhi baaki ₹1,20,000): 2 kg chawal, dal, doodh, ₹120.50 cash sale. Likh diya bill aur payment advance, haan ya nahi?",
      "hinglish",
    );
    expect(out).toBe(
      "पक्का? Ramesh (अभी बाकी 120000 रुपये): 2 किलो चावल, दाल, दूध, 120 रुपये 50 पैसे कैश सेल. लिख दिया बिल और पेमेंट एडवांस, हाँ या नहीं?",
    );
  });

  it("normalizes currency and units cleanly in English mode", () => {
    expect(normalizeForSpeech("₹120 for 2 kg rice and 1 kg sugar", "en")).toBe(
      "120 rupees for 2 kilograms rice and 1 kilogram sugar",
    );
    expect(normalizeForSpeech("₹1,20,000.50 total (500 g, 2 l, 3 pc)", "en")).toBe(
      "120000 rupees 50 paise total (500 grams, 2 liters, 3 pieces)",
    );
    expect(normalizeForSpeech("kg", "en")).toBe("kilograms");
  });
});

describe("NeuralTtsEngine", () => {
  it("is Node-safe without DOM globals and never throws", async () => {
    const engine = new NeuralTtsEngine();
    const states: TtsState[] = [];
    await expect(engine.speak("Likh diya", "hinglish", { onState: (s) => states.push(s) })).resolves.toBeUndefined();
    expect(states.at(-1)).toBe("error");
    expect(() => engine.stop()).not.toThrow();
  });

  it("skips synthesis on empty or clutter-only text", async () => {
    const predict = vi.fn();
    const engine = new NeuralTtsEngine({}, { loadVits: async () => ({ predict }) });
    const states: TtsState[] = [];
    await engine.speak("  *** ···  ", "hi", { onState: (s) => states.push(s) });
    expect(predict).not.toHaveBeenCalled();
    expect(states).toEqual(["idle"]);
  });

  it("synthesizes via neural provider, plays Audio(ObjectURL), revokes URL on end, and hits LRU cache", async () => {
    const audioEnv = makeFakeAudioEnv();
    try {
      const wav = new Blob(["RIFF-fake-wav"], { type: "audio/x-wav" });
      const predict = vi.fn().mockResolvedValue(wav);
      const loadVits = vi.fn().mockResolvedValue({ predict });
      const engine = new NeuralTtsEngine(undefined, { loadVits });

      const states1: TtsState[] = [];
      await engine.speak("Likh diya: ₹120.50", "hinglish", { onState: (s) => states1.push(s) });

      expect(loadVits).toHaveBeenCalledTimes(1);
      expect(predict).toHaveBeenCalledWith(
        { text: "लिख दिया: 120 रुपये 50 पैसे", voiceId: "hi_IN-rohan-medium" },
        expect.any(Function),
      );
      expect(audioEnv.instances).toHaveLength(1);
      expect(audioEnv.instances[0].src).toBe(audioEnv.createdUrls[0]);
      expect(audioEnv.instances[0].play).toHaveBeenCalledTimes(1);
      expect(states1).toEqual(["loading", "speaking"]);

      // Finish playback -> revokes ObjectURL and emits idle
      audioEnv.instances[0].onended?.();
      expect(audioEnv.revokedUrls).toEqual([audioEnv.createdUrls[0]]);
      expect(states1).toEqual(["loading", "speaking", "idle"]);

      // Second identical phrase hits LRU cache without re-running predict
      const states2: TtsState[] = [];
      await engine.speak("Likh diya: ₹120.50", "hinglish", { onState: (s) => states2.push(s) });
      expect(predict).toHaveBeenCalledTimes(1);
      expect(audioEnv.instances).toHaveLength(2);
      expect(states2).toEqual(["speaking"]);
      audioEnv.instances[1].onended?.();
      expect(audioEnv.revokedUrls).toHaveLength(2);
    } finally {
      audioEnv.restore();
    }
  });

  it("caps the in-memory WAV LRU cache at 32 phrases and evicts least-recently-used", async () => {
    const audioEnv = makeFakeAudioEnv();
    try {
      const predict = vi.fn().mockImplementation(async ({ text }: { text: string }) => new Blob([text], { type: "audio/x-wav" }));
      const engine = new NeuralTtsEngine({}, { loadVits: async () => ({ predict }) });

      for (let i = 1; i <= 32; i++) {
        await engine.speak(`Phrase ${i}`, "en");
      }
      expect(engine.cacheSize).toBe(32);
      expect(predict).toHaveBeenCalledTimes(32);

      // Refresh Phrase 1 so Phrase 2 becomes the oldest
      await engine.speak("Phrase 1", "en");
      expect(predict).toHaveBeenCalledTimes(32);

      // Add Phrase 33 -> evicts Phrase 2, keeps Phrase 1
      await engine.speak("Phrase 33", "en");
      expect(engine.cacheSize).toBe(32);
      expect(predict).toHaveBeenCalledTimes(33);

      await engine.speak("Phrase 1", "en");
      expect(predict).toHaveBeenCalledTimes(33); // still cached

      await engine.speak("Phrase 2", "en");
      expect(predict).toHaveBeenCalledTimes(34); // was evicted
    } finally {
      audioEnv.restore();
    }
  });

  it("cancels stale pending synthesis on stop() barge-in via monotonic runId", async () => {
    const audioEnv = makeFakeAudioEnv();
    const speechEnv = makeFakeSpeechEnv();
    try {
      let resolvePredict!: (b: Blob) => void;
      const predict = vi.fn().mockImplementation(
        () =>
          new Promise<Blob>((resolve) => {
            resolvePredict = resolve;
          }),
      );

      const engine = new NeuralTtsEngine({}, { loadVits: async () => ({ predict }) });
      const states: TtsState[] = [];
      const speakPromise = engine.speak("Pakka?", "hinglish", { onState: (s) => states.push(s) });

      await vi.waitFor(() => expect(predict).toHaveBeenCalledTimes(1));

      // Barge-in stop() before synthesis completes
      engine.stop();
      expect(speechEnv.cancel).toHaveBeenCalled();
      expect(states).toEqual(["loading", "idle"]);

      // Now stale synthesis resolves — must NOT play audio or change state
      resolvePredict(new Blob(["stale-wav"], { type: "audio/x-wav" }));
      await speakPromise;

      expect(audioEnv.instances).toHaveLength(0);
      expect(engine.cacheSize).toBe(0);
      expect(states).toEqual(["loading", "idle"]);
    } finally {
      audioEnv.restore();
    }
  });

  it("discards superseded earlier synthesis when speak() is called again immediately", async () => {
    const audioEnv = makeFakeAudioEnv();
    try {
      const resolvers: Array<(b: Blob) => void> = [];
      const predict = vi.fn().mockImplementation(
        () =>
          new Promise<Blob>((resolve) => {
            resolvers.push(resolve);
          }),
      );

      const engine = new NeuralTtsEngine({}, { loadVits: async () => ({ predict }) });
      const first = engine.speak("Pehla", "hinglish");
      await vi.waitFor(() => expect(predict).toHaveBeenCalledTimes(1));

      const second = engine.speak("Doosra", "hinglish");
      await vi.waitFor(() => expect(predict).toHaveBeenCalledTimes(2));

      resolvers[1](new Blob(["second-wav"], { type: "audio/x-wav" }));
      await second;
      resolvers[0](new Blob(["first-wav"], { type: "audio/x-wav" }));
      await first;

      expect(audioEnv.instances).toHaveLength(1);
    } finally {
      audioEnv.restore();
    }
  });

  it("stops active audio playback and revokes ObjectURL immediately on stop()", async () => {
    const audioEnv = makeFakeAudioEnv();
    try {
      const predict = vi.fn().mockResolvedValue(new Blob(["wav"], { type: "audio/x-wav" }));
      const engine = new NeuralTtsEngine({}, { loadVits: async () => ({ predict }) });
      const states: TtsState[] = [];

      await engine.speak("Pakka?", "hinglish", { onState: (s) => states.push(s) });
      expect(audioEnv.instances).toHaveLength(1);

      engine.stop();
      expect(audioEnv.instances[0].pause).toHaveBeenCalledTimes(1);
      expect(audioEnv.revokedUrls).toEqual([audioEnv.createdUrls[0]]);
      expect(states).toEqual(["loading", "speaking", "idle"]);
    } finally {
      audioEnv.restore();
    }
  });

  it("falls back to window.speechSynthesis without throwing when neural provider fails", async () => {
    const speechEnv = makeFakeSpeechEnv([
      { lang: "en-US", name: "US" },
      { lang: "hi-IN", name: "Hindi" },
      { lang: "en-IN", name: "Indian English" },
    ]);
    const engine = new NeuralTtsEngine(
      { mode: "neural" },
      {
        loadVits: async () => {
          throw new Error("offline before first model download");
        },
      },
    );

    const states: TtsState[] = [];
    await expect(engine.speak("Likh diya: ₹100", "hinglish", { onState: (s) => states.push(s) })).resolves.toBeUndefined();

    expect(speechEnv.speak).toHaveBeenCalledTimes(1);
    expect(speechEnv.spoken[0].lang).toBe("hi-IN");
    expect(speechEnv.spoken[0].voice).toEqual({ lang: "hi-IN", name: "Hindi" });
    expect(speechEnv.spoken[0].text).toBe("लिख दिया: 100 रुपये");
    expect(states).toEqual(["loading", "speaking"]);

    speechEnv.spoken[0].instance.onend?.();
    expect(states).toEqual(["loading", "speaking", "idle"]);
  });

  it("supports local-server mode and falls back to browser TTS on server error", async () => {
    const audioEnv = makeFakeAudioEnv();
    const speechEnv = makeFakeSpeechEnv([{ lang: "en-IN", name: "Indian English" }]);
    try {
      const serverWav = new Blob(["server-wav"], { type: "audio/wav" });
      const fetchOk = vi.fn().mockResolvedValue(new Response(serverWav, { status: 200 }));
      const engine = new NeuralTtsEngine(
        { mode: "local-server", serverUrl: "http://localhost:5000", voiceId: "hi_IN-rohan-medium" },
        { fetchFn: fetchOk as unknown as typeof fetch },
      );

      await engine.speak("₹500 udhaar", "hinglish");
      expect(fetchOk).toHaveBeenCalledWith(
        "http://localhost:5000",
        expect.objectContaining({
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: "500 रुपये उधार", voice: "hi_IN-rohan-medium" }),
        }),
      );
      expect(audioEnv.instances).toHaveLength(1);
      audioEnv.instances[0].onended?.();

      // Now simulate local server failure -> falls back to browser TTS
      const fetchFail = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
      const fallbackEngine = new NeuralTtsEngine(
        { mode: "local-server", serverUrl: "http://localhost:5000" },
        { fetchFn: fetchFail as unknown as typeof fetch },
      );
      await fallbackEngine.speak("Total ₹120", "en");
      expect(speechEnv.speak).toHaveBeenCalledTimes(1);
      expect(speechEnv.spoken[0].lang).toBe("en-IN");
      expect(speechEnv.spoken[0].voice).toEqual({ lang: "en-IN", name: "Indian English" });
      expect(speechEnv.spoken[0].text).toBe("Total 120 rupees");
    } finally {
      audioEnv.restore();
    }
  });

  it("uses best hi-IN / en-IN voice in browser mode", async () => {
    const speechEnv = makeFakeSpeechEnv([
      { lang: "en-US", name: "US" },
      { lang: "en-IN", name: "Indian English" },
      { lang: "hi-IN", name: "Hindi" },
    ]);
    const engine = new NeuralTtsEngine({ mode: "browser" });

    await engine.speak("Haan", "hi");
    expect(speechEnv.spoken[0].lang).toBe("hi-IN");
    expect(speechEnv.spoken[0].voice).toEqual({ lang: "hi-IN", name: "Hindi" });

    await engine.speak("Yes", "en");
    expect(speechEnv.spoken[1].lang).toBe("en-IN");
    expect(speechEnv.spoken[1].voice).toEqual({ lang: "en-IN", name: "Indian English" });
  });

  it("uses globalThis.fetch automatically in local-server mode when no fetchFn is injected", async () => {
    const audioEnv = makeFakeAudioEnv();
    try {
      const fetchSpy = vi.fn().mockResolvedValue(new Response(new Blob(["wav"], { type: "audio/wav" }), { status: 200 }));
      vi.stubGlobal("fetch", fetchSpy);
      const engine = new NeuralTtsEngine({ mode: "local-server", serverUrl: "http://localhost:5000" });

      await engine.speak("Pakka?", "hinglish");
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(audioEnv.instances).toHaveLength(1);
      audioEnv.instances[0].onended?.();
    } finally {
      audioEnv.restore();
    }
  });

  it("lazily dynamically imports @diffusionstudio/vits-web by default", async () => {
    const audioEnv = makeFakeAudioEnv();
    const predict = vi.fn().mockResolvedValue(new Blob(["lazy-wav"], { type: "audio/x-wav" }));
    vi.resetModules();
    vi.doMock("@diffusionstudio/vits-web", () => ({ predict }));
    try {
      const { NeuralTtsEngine: FreshEngine } = await import("./tts");
      const engine = new FreshEngine();
      const states: Array<[TtsState, string | undefined]> = [];
      await engine.speak("Namaste", "hinglish", { onState: (s, d) => states.push([s, d]) });
      expect(states).toEqual([["loading", undefined], ["speaking", undefined]]);
      expect(predict).toHaveBeenCalledWith(
        { text: "नमस्ते", voiceId: "hi_IN-rohan-medium" },
        expect.any(Function),
      );
      expect(audioEnv.instances).toHaveLength(1);
      audioEnv.instances[0].onended?.();
    } finally {
      vi.doUnmock("@diffusionstudio/vits-web");
      vi.resetModules();
      audioEnv.restore();
    }
  });

  it("uses DEFAULT_EDGE_TTS_URL in edge-tts mode with normalized Devanagari/English voices and caches MP3", async () => {
    const audioEnv = makeFakeAudioEnv();
    try {
      const mp3 = new Blob(["ID3-mp3"], { type: "audio/mpeg" });
      const fetchFn = vi.fn().mockImplementation(async () => new Response(mp3, { status: 200 }));
      const engine = new NeuralTtsEngine(
        { mode: "edge-tts" },
        { fetchFn: fetchFn as unknown as typeof fetch },
      );

      const states1: TtsState[] = [];
      await engine.speak("Likh diya: ₹120.50", "hinglish", { onState: (s) => states1.push(s) });
      expect(fetchFn).toHaveBeenCalledWith(
        DEFAULT_EDGE_TTS_URL,
        expect.objectContaining({
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: "लिख दिया: 120 रुपये 50 पैसे",
            lang: "hinglish",
            voice: "hi-IN-SwaraNeural",
          }),
        }),
      );
      expect(states1).toEqual(["loading", "speaking"]);
      audioEnv.instances[0].onended?.();
      expect(states1).toEqual(["loading", "speaking", "idle"]);

      // Repeated phrase hits client-side cache without re-fetching
      await engine.speak("Likh diya: ₹120.50", "hinglish");
      expect(fetchFn).toHaveBeenCalledTimes(1);
      audioEnv.instances[1].onended?.();

      // English phrase chooses en-IN-NeerjaExpressiveNeural
      await engine.speak("Total ₹100", "en");
      expect(fetchFn).toHaveBeenNthCalledWith(
        2,
        DEFAULT_EDGE_TTS_URL,
        expect.objectContaining({
          body: JSON.stringify({
            text: "Total 100 rupees",
            lang: "en",
            voice: "en-IN-NeerjaExpressiveNeural",
          }),
        }),
      );
      audioEnv.instances[2].onended?.();
    } finally {
      audioEnv.restore();
    }
  });

  it("falls back seamlessly from edge-tts server -> Piper -> browser speechSynthesis", async () => {
    const audioEnv = makeFakeAudioEnv();
    const speechEnv = makeFakeSpeechEnv([{ lang: "hi-IN", name: "Hindi" }]);
    try {
      const piperWav = new Blob(["RIFF-piper"], { type: "audio/x-wav" });
      const predict = vi.fn().mockResolvedValue(piperWav);
      const fetchFail = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));

      // Explicit serverUrl in neural mode tries /api/tts first, then falls back to Piper
      const engine1 = new NeuralTtsEngine(
        { mode: "neural", serverUrl: "/api/tts" },
        {
          fetchFn: fetchFail as unknown as typeof fetch,
          loadVits: async () => ({ predict }),
        },
      );
      const states1: TtsState[] = [];
      await engine1.speak("Pakka?", "hinglish", { onState: (s) => states1.push(s) });
      expect(fetchFail).toHaveBeenCalledWith("/api/tts", expect.anything());
      expect(predict).toHaveBeenCalledWith(
        { text: "पक्का?", voiceId: "hi_IN-rohan-medium" },
        expect.any(Function),
      );
      expect(states1).toEqual(["loading", "speaking"]);
      audioEnv.instances[0].onended?.();

      // When both edge-server (502) and Piper fail, falls back cleanly to window.speechSynthesis
      const engine2 = new NeuralTtsEngine(
        { mode: "edge-server", serverUrl: "http://127.0.0.1:5055/tts" },
        {
          fetchFn: vi.fn().mockResolvedValue(new Response(null, { status: 502 })) as unknown as typeof fetch,
          loadVits: async () => {
            throw new Error("Piper unavailable");
          },
        },
      );
      const states2: TtsState[] = [];
      await engine2.speak("Likh diya", "hinglish", { onState: (s) => states2.push(s) });
      expect(speechEnv.speak).toHaveBeenCalledTimes(1);
      expect(speechEnv.spoken[0].text).toBe("लिख दिया");
      expect(states2).toEqual(["loading", "speaking"]);
      speechEnv.spoken[0].instance.onend?.();
      expect(states2).toEqual(["loading", "speaking", "idle"]);
    } finally {
      audioEnv.restore();
    }
  });

  it("times out hung edge-tts requests at DEFAULT_EDGE_TIMEOUT_MS and falls back to Piper", async () => {
    const audioEnv = makeFakeAudioEnv();
    vi.useFakeTimers();
    try {
      let capturedSignal: AbortSignal | null | undefined;
      const hungFetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        capturedSignal = init?.signal;
        return new Promise<Response>(() => {});
      });
      const predict = vi.fn().mockResolvedValue(new Blob(["piper-wav"], { type: "audio/x-wav" }));

      const engine = new NeuralTtsEngine(
        { mode: "edge-tts" },
        {
          fetchFn: hungFetch as unknown as typeof fetch,
          loadVits: async () => ({ predict }),
        },
      );

      const states: TtsState[] = [];
      const speakPromise = engine.speak("Namaste", "hinglish", { onState: (s) => states.push(s) });
      await vi.advanceTimersByTimeAsync(4499);
      expect(capturedSignal?.aborted).toBe(false);
      expect(predict).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      await speakPromise;

      expect(capturedSignal?.aborted).toBe(true);
      expect(predict).toHaveBeenCalledTimes(1);
      expect(states).toEqual(["loading", "speaking"]);
      audioEnv.instances[0].onended?.();
    } finally {
      vi.useRealTimers();
      audioEnv.restore();
    }
  });

  it("cancels pending edge-tts request on stop() barge-in without falling back to Piper", async () => {
    const audioEnv = makeFakeAudioEnv();
    try {
      let capturedSignal: AbortSignal | null | undefined;
      const hungFetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        capturedSignal = init?.signal;
        return new Promise<Response>(() => {});
      });
      const predict = vi.fn();

      const engine = new NeuralTtsEngine(
        { mode: "edge-tts" },
        {
          fetchFn: hungFetch as unknown as typeof fetch,
          loadVits: async () => ({ predict }),
        },
      );

      const states: TtsState[] = [];
      const speakPromise = engine.speak("Pakka?", "hinglish", { onState: (s) => states.push(s) });
      await vi.waitFor(() => expect(hungFetch).toHaveBeenCalledTimes(1));

      engine.stop();
      await speakPromise;

      expect(capturedSignal?.aborted).toBe(true);
      expect(predict).not.toHaveBeenCalled();
      expect(audioEnv.instances).toHaveLength(0);
      expect(states).toEqual(["loading", "idle"]);
    } finally {
      audioEnv.restore();
    }
  });
});
