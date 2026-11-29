# Lekhni — YouTube Demo Script (2m 50s)

> **Target runtime:** ≤ 3:00 (2:50 planned)
> **Tone:** Fast, grounded, practical — built for an Indian kirana counter, zero-key offline-first.
> **Resolution:** 1440×900 browser window + terminal split on launch.

---

## Pre-Recording Checklist

1. Start the app with zero API keys:
   ```bash
   docker compose up --build
   ```
   Verify `http://localhost:5173` loads and `edge-tts` worker is listening on `:5055` (fallback: Piper WASM / browser speech).
2. Clear browser `localStorage` / IndexedDB for `localhost:5173` so the onboarding screen shows cleanly.
3. Enable **Wispr Flow** (or browser mic) and system audio capture so `hi-IN-SwaraNeural` spoken replies are audible.
4. Optional: have local Ollama running on host `:11434` (`qwen3:1.7b`) if demonstrating enhanced Q&A — or leave it off to prove 100% offline zero-key Q&A.

---

## Timed Shot-by-Shot Script

### 0:00 – 0:25 (25s) — Hook, Zero-Key Boot & 30-Second Onboarding / 1-Click Demo

- **Visual:** Terminal running `docker compose up` (no `.env` file, zero API keys) → switch to browser at `http://localhost:5173` showing Setup.
- **Narration:**
  > "Indian kirana shops don't want accounting software with 40 tax dropdowns — they want to speak a sale in Hindi or Hinglish and get an exact khata and bill. This is **Lekhni**, running locally in Docker with **zero API keys**."
- **Action:**
  1. Show the Setup card: *"Bas dukaan ka naam likhein aur shuru karein."* Point out the MRP note (*"MRP mein GST shamil hota hai — alag se tax % dalna zaroori nahi"*).
  2. Tap **Kirana starter pack jodein (8 items)** (or upload a CSV/JSON inventory preview), or click **1-Click Demo** to load *Sharma Kirana Store (Demo)* pre-seeded with multi-day bills, credit, payments, and an advance.

---

### 0:25 – 1:15 (50s) — MRP-Only Voice Billing (Hindi/Hinglish + Wispr Flow + SwaraNeural)

- **Visual:** Home workspace (`Voice Orb` on the left, `Today's total` & `Who owes how much` live KPIs on the right). Toggle **Awaaz on** and **Hinglish / हिन्दी**.
- **Narration:**
  > "Let's record an MRP-only credit sale purely by voice. Watch Wispr Flow dictate straight into Lekhni with auto-submit — no manual tax fields, no guessing."
- **Action:**
  1. Focus the voice composer and dictate via **Wispr Flow**:
     `"Sharma ji ko 2 kilo atta aur 1 litre tel udhaar"`
  2. Auto-submit triggers the pure rule-based parser (`K04`) and displays the **Pakka karein** read-back card (never a silent write — `confirmedByUser: true` is enforced on every money entry).
  3. **Audio:** `edge-tts` (`hi-IN-SwaraNeural`) speaks the Hindi/Hinglish read-back confirmation aloud.
  4. Tap **Haan** (or speak `"haan"`).
  5. **Result:** A gapless bill (`SK-...`) is issued, MRP line totals are calculated in **integer paise** (never floats), and *Sharma ji*'s balance in **Kiska kitna baaki** updates immediately.

---

### 1:15 – 1:55 (40s) — Live Khata & Append-Only Reversal Invariants

- **Visual:** Click **Sharma ji** in the live khata list → inspect transaction history → switch to **Bills** and **Today's summary**.
- **Narration:**
  > "Now suppose Sharma ji pays ₹100, or we made a mistake on an entry. Lekhni's ledger is strictly **append-only** — nothing is ever deleted or edited in place."
- **Action:**
  1. Speak/tap payment: `"Sharma ji ne 100 rupaye diye"` → read-back → **Haan**. Balance drops live.
  2. Open an entry (or a bill) and tap **Ulta karein** (*Reverse*) / **Bill cancel karein**.
  3. Highlight the confirmation notice: *"Yeh entry ulat di jayegi. Itihaas mein dikhti rahegi."*
  4. Confirm reversal → show the `ulta` reversal entry appended to the ledger, original bill number preserved (never reused), and balances recalculated cleanly.
  5. Tap **Text bhejo** (*Share text*) on any bill to show ready-to-send WhatsApp bill text.

---

### 1:55 – 2:30 (35s) — Screen-Aware AI Q&A (Offline-First + Optional Ollama)

- **Visual:** Return to **Home / Talk**, ask a screen-aware question in the composer (or tap a smart suggestion chip).
- **Narration:**
  > "Lekhni also includes a screen-aware assistant that reads your current khata and today's totals—working 100% offline with zero keys, or optionally using local Ollama on your host."
- **Action:**
  1. Ask: `"Aaj kitna udhaar baaki hai aur sabse zyada kispar hai?"`
  2. Show the instant grounded answer citing actual shop balances and daily totals—with hard guardrails (never mutates the ledger directly, never invents GST rates or HSN codes, and never outputs unverified filing claims).

---

### 2:30 – 2:50 (20s) — Zero-Key Docker Deployment & Wrap-Up

- **Visual:** Quick cut to `docker-compose.yml` / terminal `npm run gate` passing hard checks (`npm test` + `npm run eval`).
- **Narration:**
  > "One `docker compose up`, two ports—5173 for the Vite app and 5055 for the isolated `edge-tts` SwaraNeural worker—plus `host.docker.internal:11434` if you want local Ollama. Zero cloud lock-in, integer-paise invariants, and ready for the kirana counter. Thanks for watching."
