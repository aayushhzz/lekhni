# Lekhni — agent instructions

AI cash-flow and receivables assistant for Indian B2B traders, wholesalers and service contractors. Hindi, Hinglish and English. Product scope: `docs/PIVOT.md`.

Read first: `docs/DECISIONS.md` (locked decisions L1–L8), `specs/README.md` (build order). Then read **only the spec for the task you're on**. Work on the first unfinished item in the build order.

## Commands
- `npm test`: unit tests, ledger invariants, harness self-tests. Must stay green.
- `npm run eval`: parser evals (`evals/scenarios/parse/`). Prints `EVAL x/y`.
- `npm run gate`: release gate (secrets, tracked `.env`, pilot gates recorded in docs).

## Hard rules
1. **Money is integer paise.** Never a float. Never a formatted string in storage.
2. **The ledger is append-only.** Undo is a reversal entry. Nothing is deleted or edited in place.
3. **Every money write is read back and confirmed** by the user (`confirmedByUser: true`). No auto-confirm in MVP.
4. **The parser never guesses** an amount, customer or item. It returns `clarify` with a reason.
5. **Tax rates and HSN come only from the shop's own item table.** Missing rate → "tax not set", never GST-ready. Never invent a rate or a threshold. Thresholds live in config with `verifiedOn`.
6. **Bill numbers are gapless per financial year** and are never reused.
7. **Customer phone numbers need recorded consent.** Phone numbers and names are never written to logs.
8. **Speech is optional.** Typing always works. Audio is not stored.
9. Don't claim a government or GST status the bill can't prove. Avoid the words "submitted", "filed", "approved", "guaranteed" in any reply.

## Working rules
- Each task ends with its spec's **Checks** passing. Paste the `EVAL x/y` line in the summary.
- Evals and specs are the source of truth. Don't weaken a scenario to pass it. If the behaviour should change, change the spec in the same commit.
- Keep the parser and ledger pure: no `Date.now()`, no `fetch`. Time and ids are passed in.
