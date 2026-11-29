# Lekhni: pitch deck (text)

**Speak the sale. Keep the khata. Print the bill.**
A voice-first khata and GST-ready billing app for Indian kirana shops, in Hindi, Hinglish and English.

## 1. The problem and our answer

**Udhaar still lives in a paper notebook.**

The problem:
- Regular customers buy now and pay later.
- Balances slip, and disputes follow.
- Hand-written GST bills take time, and errors creep in.
- Typing on a phone is slow when you think in Hinglish.

What Lekhni does:
- Say the sale in Hindi, Hinglish or English.
- Lekhni reads it back and asks when unsure.
- You confirm, and only then is it saved.
- A GST-ready bill follows, with a UPI payment link.

Safety by design: it never guesses an amount, every money entry needs your confirmation, and nothing is deleted. Every change stays traceable.

## 2. Who it is for

**Built for India's kirana owners.**

- **~13M** kirana stores in India, 1.3 crore (Invest India estimate).
- **10–20M** range across published estimates. There is no official census yet.
- **91%** of the grocery market is still kirana, per press reports.

Who uses it: owners and staff who run credit for regular customers, and owners who think and speak in Hindi and Hinglish.

Why they switch: their own language, by voice or by typing; no account to start and no computer needed; one step writes the khata entry and the bill.

Sources: Invest India; Deccan Chronicle. Industry estimates, not a census.

## 3. What it depends on

**Five outside pieces. None of them can stop the ledger.**

- **Speech model**, on the device, in Hindi and Hinglish. If it stops: type instead.
- **Voice server**, edge-tts neural voices, in the Docker image. If it stops: replies show as text.
- **Local AI**, optional Ollama model, off by default. If it stops: the rule-based parser covers the core.
- **Hosting**, Cloudflare Workers. If it stops: one Docker command runs the same app.
- **UPI**, a payment link on the bill. If it stops: the bill still shows the amount and number.

The ledger, the parser and the GST arithmetic run with no outside service. Tax rates come only from the shop's own item table; a missing rate shows "tax not set". Today: 904 unit tests pass, parser 34 of 34, conversation flow 13 of 13.

No key is needed to start the app. Customer phone numbers are stored only with recorded consent and never written to logs. An accountant must verify the tax settings before real use.

## 4. Launch plan

**Five shops first. Then their neighbours.**

- **Months 1–2:** start with 5 to 10 shops in one neighbourhood. Reach owners through their own trader networks. Sit with each owner for a week and record what they say.
- **Months 3–6:** each owner refers one neighbouring shop. Build what owners ask for most. Set pricing together with the first shops.
- **What we measure:** entries per day, minutes to write a bill, how often owners correct a read-back, customers added to the khata.

Risks, and how we handle them:
- **Wrong tax data:** accountant sign-off before launch. Missing rates are never guessed.
- **Customer privacy:** consent is recorded before any phone number is stored.
- **Owner trust:** nothing is deleted. Every change stays traceable.

## 5. Try it

- Code: https://github.com/aayushhzz/lekhni
- Live app: https://lekhni.aayushacc5.workers.dev
- Demo video: https://youtu.be/iWxXVxmbZN4

Run it yourself, no keys needed: `docker compose up --build`, then open http://localhost:3000. The voice server runs on port 5055.
