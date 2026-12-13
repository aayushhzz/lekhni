# K23 — Business advisor (context-aware suggestions)

**Goal:** an assistant that suggests useful next steps from what it knows about *this* shop ("Sharma ji 40 din se nahi aaye, ₹3,400 baaki, yaad dilayein?"). The intelligence is in the facts code computes. A model picks, ranks and phrases suggestions. It never computes or invents a figure.
**Depends on:** K05, K19, K20, K21, K22; model layer `src/model/`, `src/ai/`. **Budget:** 5 h.

## 1. Decision: no training, no finance-specific model for MVP
- Finance-tuned public models are trained on markets and news, are mostly English, and add nothing to khata facts. Not used.
- A general instruction model (local Ollama, optional Gemini) reads a **context pack** and returns structured suggestions. The model is replaceable and optional (DECISIONS §10). With no model, the rule-based suggestions in §4 still show.
- Fine-tuning is a post-pilot option (§9). It needs consented, anonymised pilot data that does not exist yet.

## 2. Context pack (pure, built by code)
`buildContextPack(state, customers, items, commitments, collections, cash, now, config?, briefingConfig?) → ContextPack`. No clock, no fetch, no model. Same input, same output. Integer paise only (L1). `cash` is the K22 owner-entered figure (added to the signature; K22 alerts need it). Names are not in the pack: `nameLookup(customers)` gives the executor-side map.
**Built in K23 (this step):** overdue, health, cash shortage, unset-tax count, no-open-commitment facts.
**Deferred (no §4 rule reads them yet):** item movement facts (`item:slow:*`) and the per-customer payment pattern (median days to pay, paid-after-reminder count). Add them with the rule that needs them.
- `facts[]`: each `{ id, kind, subject, values, evidenceIds }`, where `id` is stable, for example `overdue:cust_12`, `health:collections`, `cash:2026-12-20`, `item:slow:atta`.
- Sources: K19 briefing and health signals, K19 overdue list, K22 alerts, K21 reminder states, per-customer payment pattern (median days to pay, last payment date, count of paid-after-reminder), item movement (sold units per week, last sold date), open commitments.
- Per-customer pattern uses only that customer's own entries. No cross-shop data, no benchmark, no market figure.
- Size cap: at most 40 facts, ranked by rule priority then amount, so the prompt stays small. The count dropped is recorded.
- The pack holds **customer ids, not names or phones**, plus a lookup table the executor uses after verification. Names and phones are never sent to a model, never logged (rule 7, L8).

## 3. Suggestion schema (closed)
```
Suggestion {
  id, type: "remind"|"ask"|"add_commitment"|"review_item"|"collect_phone"|"info",
  factIds: string[]            // at least one, all must exist in the pack
  reason: string               // one line, Hinglish by default
  action: { opens: "k21_draft"|"k20_question"|"k22_commitment"|"item_view"|"customer_view", params }  // an existing flow, never a write
  priority: 1..5
}
```
- **S1:** a suggestion never writes. It only opens a flow, and the flow's own read-back and yes (L3) apply.
- **S2:** `remind` is allowed only if K21 §2 eligibility holds. `collect_phone` is the alternative when consent is missing.
- **S3:** `type` outside the set, unknown `factIds`, an extra field, or an `action` outside the list → the suggestion is dropped.
- At most 3 suggestions shown, plus a count. No suggestion for a fact the owner dismissed, until its inputs change (K22 §3c rule).

## 4. Rule-based floor (works with no model)
Each rule is a pure function from facts to a suggestion with a fixed template per language:
- overdue and eligible → `remind`; overdue without consent → `collect_phone`;
- shortage alert → `ask` ("kaun si udhaar pehle maangein?") and a list from K22 §5;
- large single-customer concentration → `info`;
- an item with no tax rate sold → `review_item` (L5, count only);
- no commitments entered and a due date is typical for the shop's past entries → `add_commitment` hint only if the owner has entered one before. Never assumed.
The model layer may **reorder and rephrase** these and may add suggestions only from the facts. The floor guarantees a useful answer when the model is down.

## 5. Model call
- Input: the pack (ids only), the schema, the language, and a fixed system prompt kept in one file (`src/advisor/prompt.ts`). No free-text owner data besides ids.
- Output: JSON matching §3, parsed strictly. Invalid JSON gets one retry, then the rule-based floor.
- Host: localhost only for Ollama (DECISIONS §10). Gemini only if the shop turned it on, and then the pack still carries ids only. Timeout 12 s as in `src/ai/assistant.ts`.
- `<think>` blocks stripped. Output passes the shared sanitiser (K05 §6).

## 6. Verifier (the safety net)
Runs on every model suggestion, before display:
- **V1:** every number in `reason` (after formatting) must equal a value in the cited facts, byte for byte once formatted. Any number not in the cited facts → dropped.
- **V2:** every day count, date and name placeholder resolves to a cited fact.
- **V3:** forbidden words (K05 §6), threat words (K21 T1), advice to borrow or lend (DECISIONS §5), and any GST or government status claim (rule 9) → dropped.
- **V4:** causal claims ("isliye", "kyunki sales gir gayi") are allowed only when the cited fact has `causalNote: true` set by code. A model may not assert a cause.
- **V5:** no prediction language beyond "ho sakta hai" and only for facts marked `depends_on_promise`.
- A dropped suggestion is replaced by its rule-based equivalent when one exists. Drops are counted in a local metric (no text stored).

## 7. Learning from the shop (without training)
- Per-shop memory is only counters: accepted, dismissed, snoozed per `type` and per subject id. The ranker uses them (a type dismissed 3 times in a row moves down; a type acted on moves up).
- Counters are local. No export without consent (K11). No raw text is stored.

## 8. Model bake-off (decides default model)
- Fixed set of 30 scenarios in `evals/scenarios/advisor/` (10 each in en, hinglish, hi) with a seeded ledger and the expected set of valid suggestion types and fact ids.
- Score per model: verifier pass rate (must be ≥ 95% before the model is used by default), valid-type rate, Hinglish quality (founder-rated 1–5 on 10 samples), median latency on the target machine.
- Candidates: current Ollama `qwen3:4b-instruct`, the Gemini fallback, and any other candidate the founder names. Results are written into `docs/advisor-bakeoff.md` with the date. Do not claim a winner before the run.

## 9. After the pilot (not built now)
- With written consent, log anonymised (suggestion type, accepted or not) pairs. If the bake-off shows weak Hinglish phrasing or ranking, consider a small fine-tune for phrasing and ranking only. It is never given numbers to compute and the verifier stays.

## 10. Checks
- Pack tests: fixed ledger gives exact facts and ids; determinism (deep-equal) and a source grep finding no `Date.now`, `fetch` or model import; ids only, no names or phones in the serialised pack (rule 7).
- Rule floor tests: each rule on its own, including consent missing → `collect_phone`, and no commitments → no invented due date.
- Schema tests: S3 violations dropped (unknown fact, extra field, bad action).
- Verifier tests with a fake model: a changed number, a number not in cited facts, an invented customer, a forbidden word, a threat, a causal claim without `causalNote`, a prediction on a non-promise fact. Each is dropped and replaced by the rule version.
- Fallback tests: model down, invalid JSON twice, non-localhost host, timeout → the rule-based suggestions appear and the app says it used basic mode.
- No-write test: ledger and reminder state deep-equal before and after suggestions (S1).
- Ranking test: dismissal and acceptance counters change order, never the facts.
- Bake-off scenarios run with the fake transport in `npm run eval`, and the live-model run is a separate manual command. Paste the `EVAL x/y` line.

## 11. UI (advisor card on the home screen)
Rendered by `advisorCardHtml` in `src/ui/intelligence.ts`. Reads `Advice` (`shown`, `more`, `mode`) only. Rules S1 and L3 still apply: the card writes nothing; an action opens an existing flow after the owner's tap.
- **U1 List and count:** at most 3 suggestions are listed. Each shows its type, its reason, one action button and one dismiss button. When `more` is above 0, the card shows the count of the rest.
- **U2 Mode label:** `basic` shows "Verified Rules" and no model name, so the owner can see that the rule floor is in use (§5). `model` shows "AI · <model>". While loading it shows "Reasoning…".
- **U3 Empty state:** with no suggestions the card says "All caught up" and lists nothing.
- **U4 Only pure controls:** the card's buttons use only `advisor-act`, `advisor-dismiss` and `advisor-refresh`. No other write control.
- **U5 Escaped text:** a reason containing markup is shown as text, never as HTML.

## 12. UI checks
- Test for each of U1 to U5 in `src/ui/advisorCard.test.ts`.
- Visual check: the card at 360x780 in the browser pane on localhost, with at least one suggestion showing.
