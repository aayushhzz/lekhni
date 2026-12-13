# Finding 3 reconciliation: the ₹400 gap

**SIMULATED, not a real pilot.** Ids below are from the simulated run (seed `20261130`). No real shop data.

## Result
- Before the fix: ledger outstanding ₹32,338.00, driver ₹31,938.00, gap ₹400.00.
- After the fix (same seed, rerun): ledger ₹31,938.00, driver ₹31,938.00, gap ₹0.00.
- By kind after the fix, the ledger matches the driver: credit sales 166 entries ₹36,188.00; payments 35 entries −₹4,650.00; reversals 5 entries +₹206.00 (unchanged).

## Root cause
The engine let a complete payment ("Priya ne 200 rupaye diye") answer an open **amount question** on an earlier sale. The payment's amount was taken, the open sale's customer and credit flag were kept, and the entry was saved as a ₹200 **credit sale** for the wrong customer, with a bill. The driver counted the phrase as a saved payment, so the two disagree.

This is an **engine bug** (the money is wrong). The ledger is consistent: it recorded what the engine decided. The driver's count is also consistent with what the phrase said.

## Entries that cause the gap
- **sim-1043**: `credit_sale` ₹200.00, customer `c01`, created 2027-01-09 17:01 IST. The driver meant a payment of ₹200.00 from customer `c02` (phase `pay:c02`) and counted it as saved.
- **sim-1042**: the bill for sim-1043 (`SIM/2026-27/0503`, issued, ₹200.00). The bill was issued for a sale that never happened.

Kind deltas that match the gap:
- credit sales: ledger 167 (₹36,388.00), driver 166 (₹36,188.00). The extra one is sim-1043.
- payments: ledger 34 (−₹4,450.00), driver 35 (₹4,650.00). The missing one is the payment that became sim-1043.
- ₹200 credit extra + ₹200 payment missing = ₹400 gap.

## How it happened (from the run's own trace)
1. 2027-01-09 19:10 IST: a sale "3 kilo chawal, udhaar" for `c01` had no amount. The engine asked for the amount. The question is open (`ask_amount`, asked at 19:10).
2. The driver then ran that day's payments at 17:00 IST, which is earlier than 19:10. The clock in the driver goes backwards within the day. The open question's age is therefore negative, so the 10-minute expiry (S5) did not fire.
3. The payment phrase arrived. `answerPending` in `ask_amount` took its amount (200) and used the pending sale's customer and credit flag. The name in the phrase (`c02`) was ignored.

## Fix
- **Engine** (`src/engine/engine.ts`, `handleCommand`): a payment or a query is a complete new command. It drops an open `ask_amount` or `ask_item` question and is handled fresh. Undo is not in this set, because "cancel" parses as undo and must keep answering pending questions.
- **Test** (`src/engine/pending-new-command.test.ts`): reproduces the bug first (the payment was saved as a credit sale). It now checks that the payment is recorded for the named customer and no sale is saved. A second case checks that a bare amount still answers the question.
- Rerun of the simulation: `results.json` changes only in the fields listed above (outstanding, bill counts, cross-check delta, kind sums). Sales counts and the 24 "expired" outcomes are unchanged.

## Driver script: open question (not changed here)
The driver runs each day's payments at 17:00 after that day's sales, which run up to 19:10. The clock within a day is therefore not monotonic. The engine now handles this case correctly, but a driver clock that goes backwards can still affect the expiry measure (finding 1). Fixing the order changes the expired-sales count, so it belongs in a separate change that reruns the simulation. Not fixed here.

## Not checked
- The simulated shopkeeper says "haan" based on the total only, so the sim would not catch a wrong customer on a readback. Whether the readback shows the customer name clearly enough for a real shopkeeper to catch this was not checked.
- Undo as an answer to a pending question has the same shape. It was left alone because "cancel" depends on it.
