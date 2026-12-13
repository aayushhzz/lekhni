# Lekhni — Round 1 Live Demo Script (2m 45s)

> **Target runtime:** ≤ 3:00 (2:45 planned)  
> **Stack:** 100% local — `deepseek-r1:8b` + `qwen3:8b` + `qwen3:4b-instruct` (Ollama), `Kokoro-82M` (`:5055`), `Whisper-Hindi2Hinglish-Swift-ONNX` (browser WASM), zero cloud API keys.

---

## Pre-Demo Launch (2 commands, zero API keys)
```bash
~/.cache/lekhni-tts/.venv/bin/python scripts/tts_server.py &
npm run dev
```
Verify `http://127.0.0.1:5055/health` reports `"engine": "kokoro-82m"` and `ollama list` includes `deepseek-r1:8b`, `qwen3:8b`, `qwen3:4b-instruct`, `nomic-embed-text`.

---

## Shot-by-Shot Flow

### 0:00 – 0:25 — Hook & 1-Click B2B Trader Launch
- Open `http://localhost:5173` → click **Open full SMB demo** (loads *Mehta Electricals & Hardware*, GST-registered B2B Trader).
- **Narration:** *"Indian B2B traders run ₹10–15 lakh/month on credit, but still juggle paper notebooks and menu-heavy ERPs. This is Lekhni — voice-first accounts, GST billing, and 100% local AI financial intelligence."*

### 0:25 – 1:05 — Voice-First Morning Triage & Cash-Shortage Radar
- Tap the **Morning briefing** chip (or speak `"Morning briefing"`): **Kokoro-82M** speaks yesterday's sales, cash collected, and total receivables.
- Point to the **Cash-Shortage Radar**: *Havells Distributor Bill ₹50,000 due in 3 days* vs *₹15,000 cash on hand* → **₹35,000 shortfall**, with exact arithmetic and overdue clients who cover it.
- Tap/speak `"What should I do?"`: **AI Financial Advisor** (`AI · deepseek-r1:8b` + verifier proof strip: *"100% local · PII stripped (IDs only) · byte-for-byte number verifier active"*) recommends reminding *Patel Contractors* (42 days overdue).

### 1:05 – 1:45 — End-to-End Voice Collections & Promise Loop
- Speak `"Remind Patel Contractors"` (or tap **Draft Reminder →**):
  - Shows pre-filled polite message with exact balance and UPI deep-link (`mehtaelectricals@upi`).
  - Tap **Open WhatsApp →** (owner-approved hand-off, never silent).
  - Enter a **Promised Date** before the Havells due date → click **Save Promise** → watch **Cash-Shortage Radar** recalculate live!

### 1:45 – 2:20 — 3-Second Hinglish Voice Billing & Append-Only Ledger
- Speak/tap `"Patel Contractors ko 5 packet wire udhaar"`:
  - Deterministic parser (`K04`) produces mandatory **Read-Back Confirmation** (`L3`, never guesses `L4`).
  - Speak/tap **Haan** → gapless FY GST invoice (`ME/...`) issued in integer paise, CGST/SGST split, PDF & UPI QR ready.
  - Show **Ledger Proof of Integrity** on `Today` view.

### 2:20 – 2:45 — Horizontal Market Proof (3 Switchable Personas)
- Click **Service** (*Apex Print & Signage Studio*) and **Retail** (*Sharma Kirana & General Store*) in the top **Persona** bar.
- **Narration:** *"One voice-first engine across traders, contractors, and retailers — 1,275 unit tests, 201 evals, zero cloud API cost. Thank you."*
