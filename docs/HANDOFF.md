# Lekhni — handoff (13 Dec 2026)

## Goal
Lekhni: an AI cash-flow and receivables assistant for Indian B2B traders, wholesalers and service contractors. Hindi, Hinglish and English. Working name; trademark and domain check pending.

Read first: `CLAUDE.md`, `docs/PIVOT.md` (what the product is now), `docs/DECISIONS.md` (locked rules L1–L8 and scope §12), `specs/README.md` (build order).

## Status
- Ledger, parser, conversation engine, bills, voice flow, advisor, briefing, cash radar and collections are built on `main`.
- Unit tests, evals and the hard release checks pass. Eight pilot gates (G1–G7 and the tax-config check) are pending.
- The simulated pilot (120 days, invented data) reconciles to ₹0.00. It is not evidence about real shops.

## Known gaps
- Tax config is unverified (`verifiedOn: null`). Without it no bill is GST-ready.
- The AI features run only on localhost (DECISIONS §10).
- Speech provider not chosen (G4).
- Item names are matched only by exact name and alias; multi-word fix (pilot finding 2) is on an unmerged branch.
- Phone-number encryption is on an unmerged branch; check what `main` stores before any pilot.
- Relative dates ("aaj", "kal") return words only.
- Closing a financial year is not built.

## Open decisions
- Pricing for B2B (PIVOT §9).
- Market size source (PIVOT §9).
- Accountant review of tax settings (G1). Lawyer review of processor agreement and consent (G2).
- Phone access to AI (DECISIONS §10).
- Trademark and domain check for "Lekhni".

## Branches
About 45 merged feature branches and worktrees remain from build work. Only `main` matters. Delete them when convenient.
