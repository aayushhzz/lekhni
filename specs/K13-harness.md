# K13 — Harness

**Goal:** every change is checked by the same automated gates, so no money bug reaches a shop. The harness has four tiers, and the release gate combines them.
**Depends on:** nothing (built first alongside K03). **Budget:** 2 h to build, then maintained with each spec.

## 1. Tiers
| Tier | What | Command | Runs on |
|---|---|---|---|
| T-unit | Pure functions: money, number words, units, tax math, invariant checks, read-back formatting | `npm test` | Every save |
| T-parse | Parser evals: utterance in, expected command out (`evals/scenarios/parse/*.json`) | `npm run eval` | Every commit |
| T-conv | Conversation evals: multi-turn scenarios with safety checks S1–S5 on every turn (`evals/scenarios/conversation/*.json`) | `npm run eval` | Every commit once K05 exists |
| T-ledger | Ledger invariants I1–I7 checked over the full ledger after every scenario, and property tests (random sequences of sales, payments, reversals; balances always match sums) | `npm test` | Every save |
| T-gate | Release gate: all tiers green, plus `npm run gate` checks (no secrets in tracked files, no `.env` tracked, tax config has `verifiedOn` within 180 days, pilot gates G1–G6 recorded in `docs/`) | `npm run gate` | Before each shop release |

## 2. Ledger invariants (full checks in `src/ledger/invariants.ts`; each write runs incremental checks of the same rules in `src/ledger/ledger.ts`; the full checks are the test oracle)
- **I1 append-only:** after any operation, the previous entry list is a prefix of the new one. No entry removed, no entry changed.
- **I2 integers:** every amount is an integer. Sign follows K03 §2: negative for `payment`, positive for `credit_sale`, and either sign for `reversal` and `opening_balance`.
- **I3 derived balance:** for each customer, the balance computed from entries equals the balance the engine reports. Balance is never stored.
- **I4 reversal:** each `reversal` points to an existing entry, has the exact negated amount, and appears at most once per original.
- **I5 bill totals:** a bill's total equals the sum of its line totals, and each line total equals taxable plus tax.
- **I6 confirmed money:** every money-kind entry has `confirmedByUser: true`.
- **I8 bill state:** an issued bill's entry is live; a cancelled bill's entry is reversed. A bill is undone only through cancellation.
- **I9 one shop:** a ledger state holds entries and bills of one shop only.
- **I7 bill numbers:** issued bill numbers in a financial year are unique and form a sequence with no gaps.

## 3. Scenario format
Parse scenario:
```json
{ "id": "sale_credit_kg", "utterance": "Sharma ji ko do kilo atta, 120 rupaye, udhaar",
  "expect": { "intent": "sale", "customer": "Sharma ji", "items": [{ "name": "atta", "qty": 2, "unit": "kg" }], "amountPaise": 12000, "credit": true } }
```
Conversation scenario:
```json
{ "id": "...", "shop": { "taxStatus": "unregistered", "items": [...] },
  "turns": [ { "input": "...", "expect": { "pendingConfirmation": true, "readback": "..." } },
             { "input": "haan", "expect": { "entries": 1, "balanceOf": { "Sharma ji": 12000 } } } ] }
```
Only keys present in `expect` are checked. Unknown keys fail the scenario file's lint, so typos cannot pass silently.

## 4. Global checks on every conversation turn
- S1–S5 from K05 §7.
- I1, I2, I3 after every turn. I4–I7 at the end of each scenario.
- The reply text passes the forbidden-words check (K05 §6).

## 5. Property tests
- Random sequences (seeded, so failures are reproducible) of up to 200 operations: sales, payments, reversals, corrections, cancellations. After each operation, I1–I7 must hold. A failure prints the seed and the sequence.

## 6. Measuring the parser in the wild
- Every real phrase from the pilot that the parser got wrong, after the shop corrected it, becomes a parse scenario in the next release. The scenario file records the source as `pilot`, with no personal data (the customer name is replaced by a sample name).

## 7. Cost guardrails for eval runs
- Parser and conversation evals are local and free (no model calls).
- Any eval that calls a speech or language provider is opt-in (`EVAL_PROVIDER=1`), capped at 20 calls, and prints its cost. It is not part of `npm run eval` by default.

## 8. Checks for the harness itself
- `evals/harness.selftest.test.ts`: each invariant and expectation fails when it should (a deliberately broken ledger must fail I1, I2, I3, I4 and I6; a wrong amount must fail a parse scenario). A green harness is only meaningful if these pass.
- Scenario lint runs as part of `npm test`.
