# Lekhni

An AI cash-flow and receivables assistant for Indian B2B traders, wholesalers and service contractors. Speak or type a credit sale, a payment or a supplier due in Hindi, Hinglish or English, and get a correct khata entry, a bill where a tax rate is set, and a view of what is due and where cash falls short. Product scope: [docs/PIVOT.md](docs/PIVOT.md).

**Live app:** https://lekhni.aayushacc5.workers.dev  
**Demo video:** https://youtu.be/iWxXVxmbZN4

## Run it with one command

You need Docker. No API key, no `.env` file and no account is needed.

```bash
docker compose up --build
```

Then open **http://localhost:3000**. The same container also runs the voice server on port 5055, which the app uses for spoken replies. Typing works without it.

Stop it with `Ctrl+C`, or run `docker compose down`.

Without Docker (Node 22+):

```bash
npm ci
npm run build
node server.mjs      # serves dist/ on http://localhost:3000
```

## The screen

The app opens on the shop-setup screen (step 1 of 3). Shopkeepers can fill it in, or load the sample shop from the demo button.

<!-- DEMO SCREENSHOT: add docs/screenshot-home.png and uncomment -->
<!-- ![Lekhni home screen](docs/screenshot-home.png) -->

## What works without any key

- The whole app runs in the browser with no account, no server-side key and no network call needed for the core flow.
- Khata entries and credit (udhaar) balances, kept as integer paise, append-only, with undo as a reversal entry.
- Bill creation with GST line maths (CGST/SGST split) and bill numbers that are gapless per financial year. A line with no tax rate in the shop's item table is marked "tax not set".
- Hindi, Hinglish and English number words (such as "sau" and "hazaar") and the rule-based command parser. It asks when unsure, and never guesses an amount.
- Optional AI and voice features are **off** unless you turn them on. The AI bar needs a local model you run yourself (Ollama). Speech is optional: typing always works.

Tests check the ledger, the number grammar, the parser and the conversation rules (`npm test`, `npm run eval`).

## Developer commands

```bash
npm test      # unit tests and ledger invariants
npm run eval  # parser and conversation evals (prints EVAL x/y)
npm run dev   # Vite dev server with hot reload (port 5173)
npm run gate  # release gate checks
```

## Configuration (optional)

Nothing is required. `.env.example` lists the only build-time switches, all with placeholder values. Copy it to `.env` only to turn on the optional local AI bar. Docker does not read `.env` at build time, so the image never contains local settings.

## Demo video and deck

- Demo video: https://youtu.be/iWxXVxmbZN4
- Pitch: [docs/PITCH-DECK.md](docs/PITCH-DECK.md)

## Repository layout

- `src/domain`, `src/ledger`, `src/parser`, `src/engine`: money, ledger, parser and conversation logic (pure, no network calls).
- `src/ui`: the app screens. `src/billing`, `src/pdf`: bills and PDF output.
- `server.mjs`: the static server used in Docker (no dependencies).
- `specs/`, `docs/`: product specs and decisions.

## Status

Pre-pilot. The ledger, billing, parser and advisor are tested. Open items, including the accountant review of tax settings, are in `docs/HANDOFF.md`.
