# K28 — Local model routing and Kokoro-82M voice server

**Goal:** run all AI reasoning, structured intent routing, embeddings, and natural speech synthesis 100% locally on consumer hardware (16 GB unified memory) with zero cloud API keys, using Hugging Face benchmark leaders per flow.
**Depends on:** K06, K20, K23, DECISIONS §10. **Budget:** 3 h.

## 1. Local model routing (`src/model/routing.ts`, `src/model/client.ts`)
- `TASKS` includes `intent`, `chat`, `suggest`, `embed`, and `reason`:
  - `intent`: `qwen3:4b-instruct` (fallback `qwen3:8b`, `think: false`, `temperature: 0`, JSON schema enum) for deterministic command/navigation routing.
  - `reason`: `deepseek-r1:8b` (fallback `qwen3:8b`, `think: true`, `numPredict: 700`, JSON schema) for `K23` financial reasoning and advisory.
  - `chat` / `suggest`: `qwen3:8b` (fallback `qwen3:4b-instruct`) for Hinglish/English restatement and history selection.
  - `embed`: `nomic-embed-text` for local semantic matching.
- **M1 (Loopback only):** `ollamaClient` refuses any non-loopback `baseUrl` at construction.
- **M2 (Graceful fallback):** `ModelUnavailable` or invalid JSON falls back immediately to deterministic rules with no error thrown to the user.

## 2. Local natural TTS & CORS proxy (`scripts/tts_server.py`)
- Primary TTS engine: **Kokoro-82M** via `kokoro-onnx` (`kokoro-v1.0.onnx` + `voices-v1.0.bin` in `~/.cache/lekhni-tts` or `KOKORO_DIR`).
  - Synthesizes `audio/wav` locally using `af_heart` (English) and `hf_alpha` (Hindi/Devanagari), cached in a thread-safe bounded LRU cache.
  - Automatic fallback to `edge-tts` (`audio/mpeg`) if Kokoro weights are absent, and browser `speechSynthesis` if `:5055` is unreachable.
- Loopback Ollama CORS proxy: `GET /ollama/api/tags` and `POST /ollama/api/chat` proxy to `127.0.0.1:11434` with `Access-Control-Allow-Origin: *` so the browser app can call local Ollama directly.
- Privacy rule 7: request bodies, user text, names, and phone numbers are never logged.

## 3. Checks
- Routing test (`src/model/model.test.ts`): every task in `TASKS` and every non-null fallback is listed in `INSTALLED_MODELS`; `resolveModel("reason", ...)` selects `deepseek-r1:8b` when present and `qwen3:8b` as fallback.
- Client test (`src/model/model.test.ts`): `ollamaClient` rejects non-loopback hosts, passes `think` and `format` schema, and maps network/HTTP/timeout errors to `ModelUnavailable`.
- TTS server health check: `GET http://127.0.0.1:5055/health` returns `{"ok": true, "engine": "kokoro-82m", ...}` when Kokoro weights are present.
- `npm test` passes with zero network calls in unit tests.
