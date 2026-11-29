# K04 — Utterance parser

**Goal:** turn one shopkeeper utterance (Hindi, Hinglish or English, typed or dictated) into one structured command, or a clarifying question. Deterministic rules first. No model call is needed for the MVP.
**Depends on:** K02 (number words, units). **Budget:** 3 h. **Blocks:** K05.

## 1. Output contract
```ts
type Command =
  | { intent: "sale";            customer: string | null; items: ItemPart[]; amountPaise: number | null; credit: boolean | null }
  | { intent: "payment";         customer: string;        amountPaise: number }
  | { intent: "query_balance";   customer: string }
  | { intent: "query_daily_total" }
  | { intent: "query_owed_list" }
  | { intent: "undo" }
  | { intent: "correction";      amountPaise: number | null; item?: string }
  | { intent: "yes" } | { intent: "no" }
  | { intent: "greeting" }
  | { intent: "clarify";         question: string; reason: ClarifyReason }
  | { intent: "unknown";         text: string };

interface ItemPart { name: string | null; qty: number | null; unit: string | null; qtyBase?: number }
type ClarifyReason = "ambiguous_amount" | "ambiguous_total_or_per_unit" | "two_sales_in_one" | "missing_item" | "unclear_customer";
```
The parser never returns a `sale` with a guessed field. A missing value is `null`, and the engine (K05) asks.

## 2. Rules, in order
1. **Normalise** with the K03 normaliser (NFC, digits converted, punctuation to spaces, Devanagari kept).
2. **Yes/no words** alone or at the start of a sentence (haan, ha, ji, sahi, theek, ok, nahi, galat, na): return `yes` or `no`. If a number or item follows ("nahi, 110 rupaye"), return `correction` with the number.
3. **Undo:** "undo", "hata do", "galat entry hata", "last wali entry", "pichli entry cancel" → `undo`.
4. **Queries:** "balance", "kitna baaki", "kitna hai", "udhaar kiska", "aaj ka total", "aaj kitna bika", "list" → query intents. The customer name is the token before "ka/ki/ke/ka balance".
5. **Payment:** a payment verb ("diya", "de diye", "mile", "payment", "wapas diya", "paid") with an amount and a customer → `payment`. A payment with no customer → `clarify`, reason `unclear_customer`.
6. **Sale:** an item part and an amount, with optional customer ("ko", "ne", "ke liye") and optional credit word ("udhaar", "baaki", "credit", "likh do"). If there's no credit word and no customer, the default is **cash**, but the engine must confirm it.
7. **Per-unit versus total** (P5): if the sentence contains "per kilo", "kilo ka", "ka bhav", "rate" and an amount, `amountPaise` is the price **per unit**, and the parser sets the field name in `clarify` if the quantity is missing. If the quantity is present and no "per" word appears, the amount is the **line total**. When both readings are possible, return `clarify` with reason `ambiguous_total_or_per_unit`. Never assume.
8. **Two sales in one utterance** ("Ramesh ko 2 kilo chawal 240 udhaar aur 60 cash"): return `clarify`, reason `two_sales_in_one`, and ask the user to say one at a time. We don't split silently in MVP.
9. **Greetings** and filler ("namaste", "hello", "suno") → `greeting`.
10. Anything else → `unknown`. The engine answers "Samajh nahi aaya, phir se boliye" and offers the example phrases.

## 3. Entities
- **Amounts:** K02 §2 number words, `₹`, "rupaye/rupees/rs/rupya", commas. Result in paise. Amount with a decimal ("12.5 kilo" is a quantity, "12.50" is money): money decimals are allowed to two places; more than two places → `clarify`.
- **Quantities:** a number followed by a unit (K02 §3). "aadha kilo" = 500 g. "paav" = 250 g. "ek kilo" = 1 kg. No unit with a bare number → `qty` set, `unit` `null`, and the engine asks the unit.
- **Item names:** matched against the shop's item table (aliases, including Romanised variants: "aata" / "atta" / "आटा"). If no match, the item name is kept as typed and flagged unknown. Unknown items can be saved as new items, but only after the owner confirms.
- **Customer names:** the words before "ko", "ne", "ka", "ki", "ke", "ji". Honorifics are kept in the name. The customer lookup (K05 §C) decides whether it matches an existing customer.
- **Dates:** "aaj", "kal", "parso" are relative to the device date. The parser returns the word, and the engine resolves it. The parser never assumes a date.

## 4. Confidence
- Each `Command` carries `confidence: "high" | "low"`. `low` is set when any entity was matched by fuzzy alias match, or a number word was combined (for example "dhai" followed by an unknown unit). The engine always confirms `low` commands, even when the rule would otherwise allow an auto-confirm.

## 5. What the parser does not do
- No model calls, no speech recognition (K06 handles audio), no ledger writes.
- No tax or price lookups. It returns what the shopkeeper said.

## 6. Checks
- The scenario set in `evals/scenarios/parse/` (at least 25 utterances at MVP, covering each intent, each number form, mixed script, noisy input). Pass rate target: **100%** on the MVP set, and the spec is updated before any scenario is weakened.
- Unit tests for the number-word mapper and the unit table (K02 examples).
- `grep -rn "Date.now\|fetch(" src/parser` returns nothing (the parser is pure; time comes in as an argument).

## Status (built 29 Nov)
- Built: `src/parser/parse.ts`, rule order as in §2. Amounts and quantities reuse the strict number grammar in `src/domain/numberWords.ts` and the unit table in `src/domain/units.ts`.
- Scenarios: 34 in `evals/scenarios/parse/parse.json`, all passing. This covers the MVP set (≥25), the demo lines and the review's refused phrases.
- Ambiguity is always a `clarify` with a reason: two amounts (with or without "aur"), amounts without a unit or rupee word, per-unit wording, missing item, missing customer for a payment.
- **Not built yet:** (a) matching item names against the shop's item table, aliases, and fuzzy spelling (needs the item table from K03/K08); (b) customers matched against the existing khata (C2–C4 belong to K05); (c) relative dates ("aaj", "kal"), which are returned as words only; (d) multi-word item names ("chai patti" is read as "patti"); (e) the UI for `clarify` questions (K08).
- Pure: no clock, no I/O.
