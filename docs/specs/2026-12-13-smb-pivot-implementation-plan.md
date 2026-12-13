# Lekhni SMB Pivot & Local AI Stack — Implementation Plan

**Design Doc:** [2026-12-13-smb-pivot-ai-intelligence-design.md](file:///Users/aayush/.gemini/antigravity/worktrees/lekhni/product_pivot_market_expansion/docs/specs/2026-12-13-smb-pivot-ai-intelligence-design.md)  
**UI/UX Spec:** [2026-12-13-smb-ui-ux-overhaul-spec.md](file:///Users/aayush/.gemini/antigravity/worktrees/lekhni/product_pivot_market_expansion/docs/specs/2026-12-13-smb-ui-ux-overhaul-spec.md)

---

## Status Overview

### Completed in This Branch (Phases 1–3)
- [x] **Phase 1 — Local Model Routing & Kokoro-82M TTS Server**
  - Added `reason` task (`deepseek-r1:8b`, fallback `qwen3:8b`) in `src/model/routing.ts` and `think` / `numPredict` options in `src/model/client.ts`.
  - Upgraded `scripts/tts_server.py` to synthesize 100% local WAV audio via `kokoro-onnx` (`Kokoro-82M`, `af_heart` / `hf_alpha`) with `edge-tts` fallback and `/ollama/api/tags` proxy.
- [x] **Phase 2 — K23 Business Advisor (`src/advisor/`)**
  - Implemented `buildContextPack` (deterministic, integer paise, zero PII in facts), `ruleFloorSuggestions`, `verifyModelSuggestions` (V1–V5, S1–S3), `advise` (`deepseek-r1:8b` + fallback), and `advisor.test.ts`.
- [x] **Phase 3 — 3 SMB Presets & Intelligence Dashboard (`src/ui/`)**
  - Created `src/ui/presets.ts` (`trader`, `service`, `retail`), upgraded `src/ui/demoData.ts` & `src/ui/state.ts`, built `src/ui/intelligence.ts`, and wired Briefing, Cash-Shortage Radar, AI Advisor, Reminder Draft + Promise recording, and K20 Q&A into `src/ui/app.ts` + `src/ui/style.css`.

---

## Remaining Work (Phases 4–6)

### Phase 4 — Onboarding & Labels SMB Generalization
1. **Onboarding Preset Picker (`src/ui/app.ts`)**
   - Add a 3-card business type selector (`Trader`, `Service`, `Retail`) to Step 1 of `onboardingWizardView()` so new users (not just demo users) start with matching starter items, units, and tax defaults.
   - Wire `load-starter` in Step 2 & Setup to load the active preset's `items` (`BUSINESS_PRESETS[type].items`) instead of always loading kirana `STARTER_ITEMS`.
2. **Label Generalization (`src/ui/labels.ts`)**
   - Update remaining kirana-specific English/Hinglish strings (`shop_name` → `Business name` / `Business ka naam`, `setup_subtitle` → `Just enter your business name to start`, `onb_demo_shop` → `Fill demo business`).
   - Run `npm test` to verify `LABELS` key parity across `hi`, `hinglish`, and `en`.

### Phase 5 — Live Local Model & Voice Integration Check
1. **Finish Model Pulls & Verify Local Services**
   - Confirm `ollama list` includes `deepseek-r1:8b`, `qwen3:8b`, `qwen3:4b-instruct`, and `nomic-embed-text`.
   - Confirm `~/.cache/lekhni-tts/.venv` has `kokoro-onnx`, `soundfile`, `kokoro-v1.0.onnx`, and `voices-v1.0.bin`.
   - Start `scripts/tts_server.py` on `:5055` and verify `GET /health` reports `"engine": "kokoro-82m"`.
2. **Browser Proxy Fallback for Ollama (`src/ui/app.ts`)**
   - Note: If browser CORS blocks direct `http://127.0.0.1:11434` calls from `http://localhost:5173`, add `OLLAMA_ORIGINS="*"` when starting Ollama OR route `LOCAL_ADVISOR_CLIENT` through `http://127.0.0.1:5055/ollama` (which `isLoopback` allows and `tts_server.py` already proxies with CORS headers!).

### Phase 6 — End-to-End Demo Verification & Polish
1. **Unit & Eval Gate**
   - Add unit tests in `src/ui/intelligence.test.ts` covering `computeIntel`, `prepareReminderDraft`, and all 3 `buildDemoSaved` presets (`trader`, `service`, `retail`) passing ledger invariants (`checkLedger`, `checkBills`, `checkBillNumbers`).
   - Run `npm run build`, `npx tsc --noEmit`, `npm test`, `npm run eval`, and `npm run gate`.
2. **Live Demo Script Update (`docs/DEMO-SCRIPT.md`)**
   - Update the 3-minute demo script to showcase:
     1. 1-click **B2B Trader** load (*Mehta Electricals*) → Morning Briefing + Cash-Shortage Radar (`₹35,000` shortfall).
     2. **AI Business Advisor** (`deepseek-r1:8b`) → `Draft Reminder` → WhatsApp/UPI + `Save Promise` → Cash Radar updates live.
     3. **Persona Switcher** → 1-click flip to *Service Studio* and *Retail Shop*.
     4. **Voice / K20 Q&A** + **Kokoro-82M** spoken reply.
