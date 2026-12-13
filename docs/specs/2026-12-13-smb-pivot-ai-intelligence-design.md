# Lekhni SMB Pivot & Local AI Financial Intelligence — Design

**Date:** 2026-12-13
**Status:** Approved (Approach A)

## 1. Product Pivot & Anchor Persona
- **Target market:** Indian SMBs (accounts, receivables/payables, GST billing, and proactive AI financial intelligence).
- **Anchor persona:** *Mehta Electricals & Hardware Supply* (Small B2B Trader / Wholesaler, GST-registered, ₹10–15L/mo turnover, 15–30 day credit terms, supplier payables).
- **Generalizability:** Onboarding & 1-click Demo include **3 switchable presets**:
  1. `trader` — *Mehta Electricals & Hardware Supply* (B2B Trader / Wholesaler — default hero demo)
  2. `service` — *Apex Print & Signage Studio* (Service / Contractor — job/milestone billing)
  3. `retail` — *Sharma Kirana Store* (Retail Shop — daily counter & regular credit)

## 2. 100% Local Model Stack (Hugging Face Benchmarks, 16 GB M2 Pro)
| Flow | Model | Role & Guardrail |
|---|---|---|
| Deterministic Intent & Routing | `qwen3:4b-instruct` | `temperature: 0`, `think: false`, JSON schema enum |
| Financial Reasoning & Advisor (`K23`) | `deepseek-r1:8b` | Single-pass `think: true` + JSON schema; every number verified byte-for-byte against `ContextPack` |
| Multilingual Q&A & Briefing Rephrase | `qwen3:8b` | Hinglish/English phrasing; `guardRephrase` preserves every number |
| Semantic Client/Item Matching | `nomic-embed-text` | Local embeddings |
| Natural Local Voice (TTS) | `Kokoro-82M` (`kokoro-onnx`) | Local `:5055/tts` WAV synthesis (`af_heart`/`bf_emma` EN, `hf_alpha` HI), `edge-tts` / browser fallback |
| Local Speech-to-Text (STT) | `Whisper-Hindi2Hinglish-Swift-ONNX` | On-device WASM q8 |

## 3. Architecture & New/Updated Modules
1. **`src/model/routing.ts` & `src/model/client.ts`**
   - Add `reason` task (`deepseek-r1:8b`, fallback `qwen3:8b`) and `INSTALLED_MODELS` updated.
   - Support optional `think?: boolean` on `ChatRequest` so `deepseek-r1:8b` can reason in single-pass structured JSON mode while `qwen3:4b-instruct` stays `think: false`.
2. **`scripts/tts_server.py` & `src/voice/tts.ts`**
   - Upgrade `scripts/tts_server.py` to load `kokoro-onnx` (`~/.cache/lekhni-tts/kokoro-v1.0.onnx` + `voices-v1.0.bin`) as primary local engine, returning `audio/wav` (and falling back to `edge-tts` if Kokoro weights aren't present).
3. **`src/advisor/` (`K23` Business Advisor)**
   - `buildContextPack(...)` — pure, deterministic, integer paise, IDs only (no names/phones sent to model).
   - `ruleFloorSuggestions(...)` — deterministic fallback suggestions (`remind`, `collect_phone`, `ask`, `info`, `review_item`, `add_commitment`).
   - `verifySuggestions(...)` — enforces S1–S3, V1–V5 (byte-for-byte number check against cited facts, no forbidden/threat words).
   - `advise(...)` — calls `deepseek-r1:8b` (via `reason` route) with JSON schema, verifies, falls back to rule floor if unavailable/invalid.
4. **`src/ui/presets.ts` & `src/ui/demoData.ts`**
   - 3 SMB presets (`trader`, `service`, `retail`) with realistic catalogs, clients, multi-day bills, overdue balances, upcoming commitments/payables, and cash-on-hand so the Cash-Shortage Radar + Advisor fire immediately on load.
5. **`src/ui/intelligence.ts` & `src/ui/app.ts`**
   - Extend `Saved` with `businessType`, `commitments`, `cashOnHand`, `reminders`, `dismissedAlertIds`.
   - Home screen surfaces: Morning Briefing (`K19`) + 3 Health Signals, Cash-Shortage Radar (`K22`) + Payables/Cash-on-hand quick entry, AI Business Advisor cards (`K23`) with 1-tap safe actions (Collections WhatsApp/UPI draft `K21`, Promise date recording, Ask Your Business `K20`), plus Voice/Text command bar.
   - 1-click Demo switcher in header/setup to flip between *B2B Trader*, *Service Studio*, and *Retail Shop*.

## 4. Verification Criteria
- `npm test` green (excluding sandbox-blocked loopback socket tests if run inside sandbox; verify full suite).
- `npm run eval` green (`76/76` + new `advisor` tests).
- `npm run build` succeeds cleanly.
- Live `scripts/tts_server.py` serves Kokoro-82M audio on `:5055` and Ollama serves `deepseek-r1:8b` / `qwen3:8b` / `qwen3:4b-instruct`.
