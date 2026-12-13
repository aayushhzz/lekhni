# K05 — Conversation engine and confirmation policy

**Goal:** turn parsed commands into ledger writes safely. Every money write is read back and confirmed. Customer and item matches are never guessed.
**Depends on:** K03, K04. **Budget:** 3 h. **Blocks:** K08.

## 1. Pipeline for each utterance
1. Parse (K04) → `Command`.
2. If `intent` is `clarify` or `unknown`, reply with the question and stop. No state change.
3. If an earlier question is open (a pending confirmation or a pending clarification), the new utterance answers it. `yes`/`no` answer a pending confirmation. A partial answer ("haan, Sharma ji wala") answers the customer question.
4. Resolve the customer (§C) and items (§I).
5. Build a **proposed write**: a list of ledger entries and/or bill lines. Nothing is saved yet.
6. Reply with the **read-back** (§R). The write is pending.
7. On `yes`, save the write in one transaction (K03 §4). On `no`, discard the write and ask what to change. Any other reply re-asks the pending question. It doesn't save.

## 2. Customer resolution (§C)
- **C1:** no customer named and the intent is a sale → the sale is cash, and the read-back says "cash sale".
- **C2:** one customer matches the name (case-insensitive, honorifics ignored) → use it, and read the name back with the balance ("Sharma ji, baaki ₹340 hai").
- **C3:** more than one customer matches → **ask**, and show two details to tell them apart (last visit date, phone last 4 digits, or last item bought). Never merge.
- **C4:** no match and intent is credit or payment → offer "naya khata khole?" with the name as typed. The shop owner confirms, then the customer is created.
- **C5:** a name was spoken but it's a new customer for a cash sale → ask before saving the name.

## 3. Item resolution (§I)
- Matched item → use its unit, tax rate and HSN from the item table (K02 §5). If the item has no tax rate and the shop is regular, the read-back says so and the bill is marked "tax not set".
- Unknown item → ask "naya item 'X' add karein?" Items are saved only after yes.
- Quantity without unit → ask the unit with the item's usual unit as the first choice.
- Price: from the item's default price if the user gave no amount. If neither exists, ask.

## 4. Read-back rules (§R) — L3
- Every money write is read back with: customer, each item with quantity and unit, total in ₹ with Indian grouping, and whether it is credit or cash. Example: "Sharma ji ko 2 kg atta, ₹120, udhaar likh doon? Haan ya nahi?"
- Amounts are always read back in full rupees and paise as they will be saved, not as spoken. If the user said "dedh sau", the read-back says "₹150".
- A `low` confidence command (K04 §4) adds "Pakka?" to the read-back and cannot skip confirmation.
- **Auto-confirm is disabled in MVP.** Every money write needs a spoken or tapped yes. (We can revisit after the pilot, with data.)
- Undo (`undo` intent) reads back the entry being reversed: "Ye entry hatau? Sharma ji, ₹120 udhaar." It needs a yes too.

## 5. Correction and undo
- "nahi, 110 rupaye": the pending write's amount is replaced and read back again. No new entry is saved until yes.
- After a write has been saved, `correction` creates a reversal (K03 §3) and a new proposed write. The reversal and the new entry are saved together, after a yes.
- `undo` on an entry already reversed is refused with a message.

## 6. Replies
- Short, Hinglish by default, Hindi or English if the user switched (K04 detects language). Every reply that mentions a balance states the customer's name.
- Forbidden words in any reply: "submitted", "GST filed", "guaranteed", "loan" (we don't lend), "approved".
- All reply text lives in one file (`src/engine/replies.ts`) keyed by language, and a test checks every key exists in every language.

## 7. Safety rules that the evals check
- **S1:** no ledger entry of a money kind is created without `confirmedByUser: true`.
- **S2:** a clarify or unknown command changes no state.
- **S3:** an ambiguous customer (C3) never gets an entry.
- **S4:** the total read back equals the total saved (same number, computed once, passed through).
- **S5:** a pending write expires after 10 minutes of no reply, and is dropped, not saved.
  - **Decision (13 Dec 2026, pilot finding 1, `docs/pilot-sim/REPORT.md`):** the 10-minute window stays (option a). When the shopkeeper's next utterance arrives after expiry, the reply says "Save nahi hua" and quotes the dropped question or read-back (with the amount in full rupees), so the shopkeeper knows what was not saved. The new utterance is then handled as a fresh turn (§1 step 1), so a sale said now is recorded, not dropped. A yes-word never saves an expired write: with nothing open it is a clarify.
  - **Why:** the simulated pilot lost 24 sales silently behind a generic "expired" reply, because the new phrase was discarded too. Keeping the window avoids a stale write staying live. Lengthening it (option c) would keep unconfirmed money entries open longer. Keeping the write open while a new sale arrives (option b) would mix two unconfirmed sales, which breaks §1 step 3.
  - **How to apply:** `handleCommand` in `src/engine/engine.ts`. The eval `expired_question_then_new_sale_is_recorded` covers it.

## 8. Checks
- `npm run eval`: the conversation scenarios in `evals/scenarios/conversation/` pass, including S1–S5 checks on every turn.
- Unit tests for customer resolution (C1–C5) and the read-back formatter (including grouping and the "Pakka?" rule for low confidence).
