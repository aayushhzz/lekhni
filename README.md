# Lekhni

Voice-first khata (credit ledger) and GST-ready billing for Indian kirana shops. Speak or type a sale, a credit or a payment in Hindi, Hinglish or English, and get a correct khata entry and a bill.

**Live app:** https://lekhni.aayushacc5.workers.dev

[![Test and deploy](https://github.com/aayushhzz/lekhni/actions/workflows/deploy.yml/badge.svg)](https://github.com/aayushhzz/lekhni/actions/workflows/deploy.yml)

Every push to `main` runs the type-check, tests and evals, then redeploys the Cloudflare Worker.

## Run it with one command

You need Docker. No API key, no `.env` file and no account is needed.

```bash
docker compose up --build
```

Then open **http://localhost:3000**.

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

- Demo video: `[ADD VIDEO LINK HERE]`
- Pitch deck: `[ADD DECK LINK HERE]`

## Repository layout

- `src/domain`, `src/ledger`, `src/parser`, `src/engine`: money, ledger, parser and conversation logic (pure, no network calls).
- `src/ui`: the app screens. `src/billing`, `src/pdf`: bills and PDF output.
- `server.mjs`: the static server used in Docker (no dependencies).
- `specs/`, `docs/`: product specs and decisions.

## Status

Hackathon submission build. The khata, billing and parser logic is tested. Items still open are listed in `docs/HANDOFF.md`, including the accountant review of tax settings.
