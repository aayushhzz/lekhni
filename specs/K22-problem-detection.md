# K22 — AI detects a problem (overdue and cash-shortage alerts)

**Goal:** surface the two problems a shopkeeper cares about early: customers going overdue, and an upcoming cash shortage. Detection is rule-based and explainable. A model may phrase the alert; it never decides whether there is one.
**Depends on:** K03, K19, K21. **Budget:** 3 h. **Blocks:** the demo flow (§6), K23.

## 1. What we can and cannot know
- The ledger holds credit given and money collected from customers. It does **not** hold supplier bills, rent, salaries or cash in hand (DECISIONS §5: no purchase bills, no supplier accounts).
- So a cash-shortage alert is only possible against amounts **the owner enters**: `commitments` (what must be paid out, to whom as free text, amount, due date) and `cashOnHandPaise` (optional, owner-entered with a date). **Rule 5 spirit:** never invent a figure or assume an expense.
- No commitments entered → no shortage alert, and the app says "upcoming kharche daalein to cash check ho sakta hai". It never guesses.

## 2. Commitments
- `Commitment { id, label, amountPaise, dueDate, createdAt, status: open|paid|cancelled }`. Integer paise (L1). Stored in its own list, **not** in the ledger. Changing status appends an event; nothing is edited in place.
- Owner-only to create or change (K10). The label is never logged (rule 7).
- Entered by voice or text through the K05 flow with read-back and yes (L3). A parse that is unsure returns `clarify` (L4).

## 3. Pure detectors
`detectProblems(state, customers, commitments, reminders, config, now) → Alert[]`. No clock, no fetch, no model. Same input, same output.

### 3a. Overdue alert
- From K19 §3. `Alert { code: "overdue", customerId, balancePaise, daysSincePayment }`, one per customer, severity by days (`watch` at the threshold, `act` at 2×).
- Customers already in an open K21 reminder show "yaad dilaya gaya" and do not raise a new alert until `no_response`.

### 3b. Cash shortage alert
For each future due date D within `horizonDays` (config, default 14), in order:
- `need(D)` = sum of open commitments due on or before D.
- `have` = `cashOnHandPaise` (if entered and not older than `staleDays`, default 3; otherwise the alert says the figure is old) + **expected collections**.
- **Expected collections are not forecast.** They are only: balances where a K21 reminder is `promised` with a promised date ≤ D. Weighted by 1.0, no probability model, no extrapolating from history.
- Shortage when `need(D) > have`. `shortfallPaise = need(D) − have`.
- Alert carries the inputs: `needPaise`, `havePaise`, `dueDate`, which commitments, which promises. The screen can show the arithmetic.
- If `cashOnHandPaise` is missing: the alert is `unknown`, "cash ki raashi batayein" and no shortfall number.
- Severity: `act` if D ≤ 3 days, else `watch`.

### 3c. Ordering and noise control
- Max 5 alerts shown, most severe first, then by amount, then id. The rest counted.
- An alert id is stable (`code + subject + dueDate`). Dismissed alerts stay dismissed until their inputs change (balance, amount or date).

## 4. Wording
- Alerts say "ho sakta hai" for anything that depends on a promise. No "guaranteed", "approved", "submitted", "loan" (K05 §6). No advice to borrow, no credit offers (DECISIONS §5).
- Every number in the text comes from the `Alert` object, formatted once. A model rephrase must keep every number, name and date byte-for-byte or the template is used.
- Text exists in `en`, `hinglish`, `hi` keyed in `replies.ts`, with a key-parity test.

## 5. Links to the other parts
- An `overdue` alert has one action: "Yaad dilane ka draft banao". It opens the K21 draft for that customer, and the shopkeeper approves it there. Alerts never send anything.
- A `cash_shortage` alert lists the customers whose collection would close the gap: overdue balances, largest first, until the sum covers `shortfallPaise` or the list ends. This is a list of facts, not a prediction.
- K19 shows the top alert in the briefing.

## 6. Demo flow (acceptance for the whole feature set)
One scripted run against a seeded ledger, in order:
1. **Morning briefing:** dashboard shows yesterday's sales, cash collected, outstanding dues and health signals (K19).
2. **Ask:** "Sabse zyada udhaar kiska hai?" gives the right name and amount with evidence (K20).
3. **Record:** "Sharma ji ko 2 kilo atta 120 mein udhaar" → read-back → "haan" → ledger entry and balance update (K05).
4. **Detect:** with a seeded commitment ₹20,000 due in 3 days and a stated cash on hand, a shortage alert shows the arithmetic and the overdue customers who could cover it (K22). An overdue customer alert shows too.
5. **Act:** a reminder draft is prepared for the top overdue customer with consent on record. The owner sees the exact text and UPI request, taps approve, and the share sheet opens. The ledger is unchanged until a real payment is entered and confirmed (K21).
- The run is a scenario in `evals/scenarios/demo/` with fixed `now`. It uses no model and no network, and passes with the fallback parser.
- WhatsApp is the phone's own share (DECISIONS §8). The demo never claims a message was delivered.

## 7. Checks
- Overdue detector tests: boundary at the threshold, severity at 2×, balance ≤ 0 never alerts, a customer with an open reminder is suppressed.
- Shortage tests with fixed numbers: need > have, need = have (no alert), no commitments (no alert and a hint), cash missing (`unknown`, no shortfall), stale cash (flagged), a promise that closes the gap, a promise dated after D (ignored).
- No-forecast test: a ledger with a strong history of payments but no promises yields no expected collections.
- Property test: `shortfallPaise` is an integer ≥ 0, and equals `need − have` from the inputs shown on the alert.
- Determinism test and grep: no `Date.now`, `fetch` or model import in the detector.
- Noise test: more than 5 alerts → 5 shown and a count; a dismissed alert returns only after its inputs change.
- Wording tests: key parity in all languages, no forbidden word, numbers match the alert.
- Commitment tests: needs confirm (L3), owner-only, integer paise, unclear parse → `clarify`.
- Demo scenario passes end to end. Paste the `EVAL x/y` line.
