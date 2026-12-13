# K20 — Talk to your business (ask)

**Goal:** the shopkeeper asks a question in Hindi, Hinglish or English ("is hafte kitna udhaar gaya?", "Sharma ji ka kitna baaki hai?", "sabse zyada kaun deta hai?") and gets a correct number. The number comes from a fixed, tested query. A model may only pick which query and rephrase the answer.
**Depends on:** K03, K04, K05, K19 (shares the date and sum helpers). **Budget:** 4 h. **Feeds:** K23 (the advisor opens K20 questions).

## 1. Read-only by construction
- **Q1:** ask never writes. The module gets a `LedgerState` and returns an `Answer`. It has no handle to `appendEntry`, `issueBill` or `reverseEntry`. A test checks the ledger is deep-equal before and after every scenario.
- **Q2:** a question that sounds like a write ("Sharma ji ko 100 udhaar do") is not an ask. It goes to the normal parser and confirmation (K05). The ask router returns `not_a_query`.
- **Q3:** no numbers come from a model. A model may only return a `QueryPlan` (§2). The executor computes the figures.

## 2. Query plan (closed set)
```
QueryPlan =
 | { q: "balance", customer }                        // one customer's balance
 | { q: "owed_list", limit?, minPaise? }             // who owes, largest first
 | { q: "sales_total", range, kind?: cash|credit|all }
 | { q: "payments_total", range }
 | { q: "customer_history", customer, range?, limit? }
 | { q: "top_customers", range, by: "sales"|"payments", limit? }
 | { q: "item_sales", item, range }
 | { q: "overdue_list" }                             // reuses K19 §3
 | { q: "bill_lookup", number }
range = today | yesterday | this_week | last_week | this_month | last_month | { from, to }   // IST dates
```
- Anything else → `unsupported`, with one line saying what can be asked. No free-form SQL, no code, no formula from text.
- Dates are IST. Weeks start Monday. `this_month` is the calendar month. Ranges are inclusive start, exclusive end, and one helper does this for everything (shared with K19).

## 3. Routing
1. Deterministic router first (`src/ask/route.ts`): keyword and number-word rules map the common phrasings to a plan. Covered in `en`, `hinglish`, `hi`.
2. If the router returns `none` and the model is reachable on localhost (DECISIONS §10), the model may propose a `QueryPlan`. The plan is validated against the closed set; any invalid or extra field → `unsupported`.
3. No model: `none` becomes `unsupported`. The app says it is using the basic mode in one line.
- **R1:** the model never sees the full ledger. It sees the question text only. Customer names in the question are resolved by the executor, not the model.
- **R2:** the question text is not stored or logged (rule 7).

## 4. Entity resolution (L4: never guess)
- Customer names use the K05 §2 rules. More than one match → ask which, with two details to tell them apart. No answer is produced until chosen.
- No match → "Is naam ka koi khata nahi mila", no number.
- Item names use the item table. Unknown item → ask, never fuzzy-guess a different one.
- A missing range defaults only where the table says so: `balance` has none, `sales_total` with no range asks "kis din ka?".

## 5. Answer shape
```
Answer { plan, valuePaise|rows, asOf: ISO date, lang, text, evidence: {entryIds|billIds}[] }
```
- Money is integer paise in `value`; text is formatted by the reply layer with Indian grouping.
- Every answer carries `evidence` (entry or bill ids) so the screen can show "dekhein". A count of evidence rows must reconcile with `value` (test).
- Empty result → "Koi entry nahi mili" and `value` 0, never a made-up figure.
- Rows are capped at 10 in speech, with "aur N hain" and a full list on screen.
- A balance answer states the customer's name (K05 §6).
- Forbidden words are filtered by the shared sanitiser. Replies never say a GST status the data can't prove (rule 9).

## 6. Privacy
- Phone numbers are never part of an answer unless the user asked for that customer's phone, and only if consent is on record (L8).
- Ask has no external calls except the optional localhost model.

## 7. Checks
- Router table test: at least 15 phrasings per language map to the expected plan; at least 10 `not_a_query` writes route away from ask.
- Executor tests with a fixed ledger: each plan returns the exact paise value; reversals reduce totals; cash sales do not change a balance (K03 §2).
- Reconciliation test: `sum(evidence amounts) == value` for every plan that has evidence.
- Property test: for random ledgers, `balance` equals `balance()` from K03, and `owed_list` total equals K19 `totalOutstandingPaise`.
- Read-only test: ledger deep-equal before and after, over all scenarios (Q1).
- Model guard tests (fake transport): invalid plan, extra field, plan with a number in it, timeout, and non-localhost host all end as `unsupported` or the deterministic answer.
- Ambiguity test: two "Sharma" customers → a question, no value.
- `npm run eval`: new scenarios in `evals/scenarios/ask/`; paste the `EVAL x/y` line.

## 8. Implementation notes (as built)
- Code: `src/ask/` (`range.ts`, `plan.ts` closed set, `route.ts` router, `execute.ts` executor, `ask.ts` entry point and model guard, `text.ts` replies, `testkit.ts` fixture). `addDays` is exported from `src/briefing/briefing.ts` and shared; K19 behaviour is unchanged.
- Evidence is a list of `{entryId}` or `{billId}` rows (not `{entryIds|billIds}[]`). Payments are stored negative, so `payments_total` and `top_customers` by payments reconcile as the negated sum of their evidence.
- A question with no period (sales, payments, top customers, item sales) asks "kis din ka?" and gives no figure. This includes "sabse zyada kaun deta hai" with no period, which therefore asks rather than answers.
- Customer names are matched by `matchCustomers` (K05). A query with a name the khata does not have says no khata. A sales or payment question with a word that is neither a name nor an item asks, rather than answering the total.
- The model is asked through the `intent` route. It sees only the question text, and only a plan that passes `validatePlan` is run.
- Not wired into the screen in this step. The spec has no UI check; the ask UI is a follow-up.
