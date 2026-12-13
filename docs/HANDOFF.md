# Lekhni — handoff (29 Nov 2026)

## Goal
Lekhni: a voice-first khata (credit ledger) and GST-ready billing app for Indian kirana shops. Hindi, Hinglish and English. Working name, trademark and domain check still pending.

Read first: `CLAUDE.md` (hard rules), `docs/DECISIONS.md` (locked decisions L1–L8), `specs/README.md` (build order and cut line).

## Status
- K01 scope: done.
- K02 domain rules (money, number words, units, GST line maths, tax config): done.
- K03 ledger (append-only, reversals, bill issuing, cancellation): done.
- K04 parser: done. `EVAL 34/34` (`npm run eval`).
- Unit tests: 102/102 (`npm test`). Type-check clean.
- K05 conversation engine: done. `src/engine/` (pipeline, C1–C5, read-back, S1–S5). Conversation evals `EVAL 13/13`; C2 and C4 unit tests added in `src/engine/engine.test.ts`.
- K06–K13 and the UI: not started.
- Nothing is committed. `git init` was run, but there are no commits and no remote.
- `npm run gate`: hard checks pass; 6 pilot gates pending (G1–G6, recorded in `docs/`).

## Key decisions made in this build
- Money is integer paise everywhere. Formatting is display only.
- Ledger is append-only. Undo is a reversal entry. A bill's own entry is undone only through `cancelBill` (I8).
- One ledger state = one shop (I9).
- Every money write needs `confirmedByUser: true` (I6).
- Each write runs incremental checks (`assertTransition` in `src/ledger/ledger.ts`). The full checks in `src/ledger/invariants.ts` are the test oracle. Ten thousand bills take about 2.3 s.
- Number words use a strict grammar (`src/domain/numberWords.ts`). "sawa do sau", "hazaar lakh", "sau sau" and similar are refused.
- A cash sale never changes a balance, even when a customer is named, and neither does its reversal.
- Bill lines are recomputed with the tax rules on issue. Mismatches are refused.
- CGST/SGST: CGST = floor(tax/2), SGST = the rest. Accountant to confirm (G1).
- Parser: rule-based, no model call. Anything uncertain returns `clarify` with a reason.

## Files
- `src/domain/money.ts`: `formatINR`, `assertPaise`
- `src/domain/numberWords.ts`: `wordsToPaise` (strict grammar), `isNumberToken`, `wordValue`
- `src/domain/units.ts`: `toBase`, `unitInfo`, `perUnitBase`, `QUANTITY_WORDS`
- `src/domain/tax.ts`: `computeLine` (takes `qtyBase`, `perUnitBase`, `unitPricePaise`, `taxRatePercent`, `intraState`)
- `src/config/tax.ts`: `TAX_CONFIG` (`verifiedOn: null` for all, so not verified), `taxConfigVerified()`
- `src/ledger/invariants.ts`: `balanceOf`, `checkLedger`, `checkBill`, `checkBillNumbers`, `checkBills`, `checkSingleShop`
- `src/ledger/ledger.ts`: `emptyLedger`, `appendEntry`, `reverseEntry`, `issueBill`, `cancelBill`, `balance`, `financialYearOf`, `LedgerError`
- `src/ledger/types.ts`: `StoredEntry`, `BillLine` (has `perUnitBase`), `Bill`, `LedgerState`
- `src/parser/parse.ts`: `parse(text): Command`
- `src/parser/types.ts`: `Command`, `ItemPart`, `ClarifyReason`
- `evals/parse.eval.test.ts`, `evals/expect.ts`, `evals/scenarios/parse/parse.json` (34 scenarios)
- `evals/harness.selftest.test.ts`
- `scripts/gate.mjs`
- Tests: `src/domain/domain.test.ts`, `src/domain/numberWords.grammar.test.ts`, `src/ledger/*.test.ts` (including `property.test.ts`, which uses an independent balance oracle, and `review.test.ts`, which includes the 10k speed test)
- Specs: `specs/K01`–`K13`, `specs/README.md`
- Docs: `docs/DECISIONS.md`

## Commands
- `npm test`
- `npm run eval`
- `npm run gate`

## Work left: K05 (the next task)
Spec: `specs/K05-engine-confirmation.md`. Build the conversation engine that turns parsed commands into confirmed ledger writes.
- Pipeline per utterance: parse (K04) → resolve customer (C1–C5) and items (I) → build a proposed write → read back (R) → save only on yes (one transaction via `issueBill` / `appendEntry` / `reverseEntry`).
- Customer resolution: never merge two matches (C3). A new customer needs an explicit "naya khata" yes (C4).
- Item resolution: unknown item → ask before saving (I). Missing tax rate → bill marked "tax not set".
- Read-back on every money write, with a "Pakka?" for low confidence. No auto-confirm in MVP.
- Safety checks S1–S5 (K05 §7), checked on every conversation turn.
- Replies in one file (`src/engine/replies.ts`), keyed by language; a test checks every key exists in all three languages; forbidden words (K05 §6).
- Pending write expires after 10 minutes (S5). The engine is pure: time and ids are passed in.
- Conversation evals: create `evals/scenarios/conversation/` and a runner. Add a conversation tier to `npm run eval`, alongside the parse tier.

## Known gaps (carry forward)
- The parser does not match item names against the shop's item table or aliases, and does not match customers against the khata (K05 does customers; item-table matching needs the K08 setup flow).
- Relative dates ("aaj", "kal") are returned as words only.
- The tax config has no verified values, so the release gate stays pending (G1).
- The 180-day age check on tax values is not built (gate).
- Closing a financial year is not built, so reversals after a year closes are allowed for now.
- Bill items are not append-only at the bill level beyond the transition checks above.
- Speech provider not chosen (K06 measurement not done). Nothing audio-related is built.

## Open questions for the founder or experts
- Accountant (G1): tax thresholds, composition limits, the odd-paisa CGST/SGST rule, and whether bills need an HSN code per line.
- Lawyer (G2): processor agreement and consent text.
- Speech provider measurement (K06 §4) and the choice between cloud and on-device speech.
- Pricing test (K12 §4).
- Name clearance for "Lekhni" (trademark register, app stores, domain).

## Related project (not active)
- `/Users/aayush/Desktop/Projects/bolsewa`: the hackathon project (BolSewa) was archived to `archive/hackathon-2026-11/`. Its submission deadline is 30 Nov, 11:59 pm, and it was **not** submitted. Nothing in that folder is live.
