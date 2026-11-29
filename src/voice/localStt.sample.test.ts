// K06 §8 check: one real WAV through the local Whisper model, in Node. Skipped unless STT_SAMPLE names a WAV file.
// Usage: STT_SAMPLE=/path/to/sample.wav STT_SCRATCH=/path/to/empty/dir npx vitest run src/voice/localStt.sample.test.ts
// Prints the model name, the model size, the time, and the transcript. Expected text, if set: STT_EXPECT.
import { describe, expect, it } from "vitest";
import { cpSync, mkdirSync, readFileSync, statSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_STT_MODEL, LocalStt, LocalWhisperProvider, SPLIT_FILES, nodeLoader } from "./localStt";

const SAMPLE = process.env.STT_SAMPLE;
const SCRATCH = process.env.STT_SCRATCH;

describe.skipIf(!SAMPLE || !SCRATCH)("local model on a real WAV", () => {
  it("transcribes the sample and reports time and transcript", async () => {
    const root = join(SCRATCH as string, "models");
    // Copy the shipped model folder and join the split decoder into one file (Node reads whole files).
    if (!existsSync(join(root, LOCAL_STT_MODEL, "onnx", "encoder_model_quantized.onnx"))) {
      mkdirSync(root, { recursive: true });
      cpSync(join("public", "models"), root, { recursive: true });
      for (const [file, parts] of Object.entries(SPLIT_FILES)) {
        const joined = parts.map((p) => readFileSync(join(root, LOCAL_STT_MODEL, p)));
        writeFileSync(join(root, LOCAL_STT_MODEL, file), Buffer.concat(joined));
      }
    }
    const modelBytes = ["onnx/encoder_model_quantized.onnx", "onnx/decoder_model_merged_quantized.onnx"]
      .reduce((n, f) => n + statSync(join(root, LOCAL_STT_MODEL, f)).size, 0);

    const stt = new LocalStt(nodeLoader(root + "/"));
    const provider = new LocalWhisperProvider(stt);
    const t0 = performance.now();
    await stt.ensureLoaded(() => {});
    const loadMs = performance.now() - t0;

    const wav = readFileSync(SAMPLE as string);
    const t1 = performance.now();
    const lang = process.env.STT_LANG === "en" ? "en" : "hi";
    const out = await provider.transcribe(new Blob([wav]), { lang, hintTerms: [] });
    const runMs = performance.now() - t1;

    console.log(
      `SAMPLE model=${LOCAL_STT_MODEL} q8 size=${(modelBytes / 1e6).toFixed(1)}MB load=${Math.round(loadMs)}ms ` +
        `transcribe=${Math.round(runMs)}ms text="${out.text}"`,
    );
    expect(out.text.length).toBeGreaterThan(0);
    if (process.env.STT_EXPECT) console.log(`SAMPLE expected="${process.env.STT_EXPECT}"`);
  }, 600_000);
});
