# Lekhni — B2B trader demo script (about 3 minutes)

Target: about 3 minutes. Story: a trader sees what is due, asks for advice, sends one reminder, and records a promise that changes the cash picture.

## Before you start
```bash
~/.cache/lekhni-tts/.venv/bin/python scripts/tts_server.py &   # optional voice, port 5055
npm run dev                                                    # http://localhost:5173
```
Check `http://127.0.0.1:5055/health` reports `"engine": "kokoro-82m"`. If the voice server or Ollama is down, the demo still runs on rules, and the app says so in one line. Say that out loud rather than hiding it.

## Shot list

### 0:00–0:25 — Open on the trader
- Click **Open full demo**. It loads *Mehta Electricals & Hardware*, a GST-registered B2B trader.
- Say: *"B2B traders carry credit to contractors and retailers for 15 to 30 days, and pay suppliers on fixed dates. Lekhni shows where the cash gap is before it hits."*

### 0:25–1:05 — Morning briefing and cash radar
- Tap **Morning briefing**. The briefing shows yesterday's sales, cash collected and total receivables.
- Point to the **Cash-Shortage Radar**: *Havells distributor bill ₹50,000, due in 3 days* against *₹15,000 cash on hand* gives a **₹35,000 shortfall**. The arithmetic is shown on screen.
- Point to the clients who can cover it.

### 1:05–1:45 — Advice, then one reminder
- Ask *"What should I do?"* The advisor names one client to remind and gives the reason in numbers.
- Tap **Draft reminder**. The draft shows the balance, the due date and the UPI link. Nothing is sent until the owner taps send.
- Record a **promised date** before the Havells due date and tap **Save promise**. The radar's *Promised* figure updates.

### 1:45–2:25 — Voice sale with read-back
- Say or type *"Patel Contractors ko 5 packet wire udhaar"*.
- The app reads back the sale and waits. Say *haan*. The entry is saved as a credit sale, and the bill number is gapless for the financial year.
- If the item has no tax rate in the catalogue, the bill says **tax not set**. Do not claim it is GST-ready.

### 2:25–2:55 — Switch the business type
- Switch from **Trader** to **Service** (*Apex Print & Signage Studio*). Same engine, different starter data.

### 2:55–3:00 — Close
- Say: *"Every number comes from the ledger. Every money entry waits for your yes. The AI suggests; you decide."*

## If something goes wrong
- **Voice fails:** use the keyboard button and type the same sentence.
- **AI is off:** the advisor shows *Verified Rules*. Say so and continue.
- **A number looks wrong:** undo is a reversal entry. Show it. Never edit the figure.

## Do not say
- "Files GST", "GST-ready" for a bill with no tax rate, "submitted", "approved", "guaranteed".
- "Zero hallucination" or "$0 cost". The verifier checks numbers against the ledger; it does not check the whole answer.
- Any kirana, retail or counter-shop framing.
