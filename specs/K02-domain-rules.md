# K02 — Domain rules: money, units, khata, GST

**Goal:** one place where the money, unit and tax rules are defined, so the parser, ledger and billing all agree.
**Depends on:** K01 decisions L1, L5, L6. **Budget:** 1 h. **Owner:** agent with a human accountant review.

## 1. Money
- Store every amount as an **integer number of paise** (1 rupee = 100 paise). Type: `Paise = number` with `Number.isInteger` checked at every boundary.
- Display in Indian grouping: ₹1,20,000. Helper `formatINR(paise)`. Always show two decimals in bills (₹1,234.50), never in chat ("₹1234.5" is not allowed).
- Rounding: round half up to the nearest paisa only when a percentage tax is applied. Never round the customer's total down silently. Tax is computed per line, rounded per line, then summed, so line totals and the bill total always match (see K07).
- Sign follows K03 §2: `credit_sale` is positive, `payment` is negative, a reversal is the opposite of what it reverses, and `opening_balance` can be either sign.

## 2. Indian number words (used by the parser, K04)
| Word (Hindi, Romanised, Devanagari) | Value |
|---|---|
| ek, एक | 1 |
| do, दो | 2 |
| teen, तीन, char, paanch, das, बीस, सौ, sau, सौ | 3, 4, 5, 10, 20, 100 |
| dedh / derh / डेढ़ | 1.5 (only directly before a scale: "dedh sau" = 150) |
| dhai / ढाई | 2.5 (only directly before a scale: "dhai lakh" = 2.5 lakh) |
| sawa / सवा | 1.25 (only directly before a scale: "sawa lakh" = 1.25 lakh) |
| paune / पौने | a quarter less than the scale after it ("paune do sau" = 200 − 25); "paune do" alone = 1.75 |
| hazaar / hazar / हज़ार | 1,000 |
| 1 to 99 in Hindi, for example pachas = 50, pachhattar = 75, chhihattar = 76, nabbe = 90 | the exact value, from one tested table |
| lakh / lac / लाख | 100,000 |

Examples the parser must handle: "dedh sau" = 150, "dhai sau" = 250, "paune do sau" = 175, "ek hazaar" = 1000, "dhai lakh" = 250000 rupees (25000000 paise).

`paune` means "minus a quarter of the scale": "paune do sau" = 200 − 25; "paune hazaar" = 1000 − 250. Implemented in `src/domain/numberWords.ts`.

Money is always the **final** amount the customer owes for the item line, in rupees. The parser never assumes "per kg" versus "total" — it asks when the sentence is unclear (K04 rule P5).

## 3. Units
- Weight: kilo / kg / किलो, gram / g / ग्राम, quintal / क्विंटल (100 kg).
- Volume: litre / l / लीटर, ml, packet / पैकेट, piece / pc / नग / पीस.
- Count: number, dozen / दर्जन (12).
- Conversions stored in one table. 1 kg = 1000 g. 1 quintal = 100 kg. Quantities are stored in the unit the user said **and** the base unit (grams or millilitres or pieces) so totals add up.
- Two items with different units (for example, 500 g and 1 kg of the same item) are not added together. The ledger keeps them separate, and the bill shows each line.

## 4. Khata (credit ledger)
- A **customer** has an id, a display name, an optional phone number (consent required, K11) and a list of **ledger entries** (K03).
- **Balance** = sum of signed entries. Positive means the customer owes the shop. Zero means settled. Negative means the shop owes the customer (advance); show this in a different colour and label, "advance".
- A **credit sale** adds the bill total to the balance. A **cash sale** adds nothing to the balance (it's recorded for the daily total only). A **payment** subtracts from the balance.
- Customer names: stored as the user typed them, with "ji" and honorifics kept in the display name ("Sharma ji"). Matching is case-insensitive and ignores honorifics and extra spaces. Two customers with the same matched name are never merged automatically (K05 rule C2).

## 5. GST and bills
- **Registration and scheme thresholds change.** The values are **config**, never constants in code. Each value has `verifiedOn` and `source`. As of this spec, the figures to verify are: the turnover threshold for compulsory GST registration for goods (₹40 lakh in most states, ₹20 lakh in the special-category states), and the composition scheme turnover limit for traders. **An accountant confirms the current values before pilot (K12).**
- The shop chooses one tax status in setup:
  - **Unregistered:** no GST on the bill. The bill says "Bill (not a GST invoice)". No GSTIN field shown.
  - **Composition:** no GST charged to the customer. The bill says "Composition dealer — tax not charged". The shop's GSTIN appears on the bill.
  - **Regular:** GST is charged per item. Each item needs an HSN code and a tax rate from the shop's item table. **If any item in a bill lacks a rate, the bill is marked "tax not set" and is not GST-ready (L5).**
- Tax rates are **owner-entered** in the item table. The app ships with an empty table. The parser may suggest a common HSN code, but the owner confirms it. We never auto-apply a rate.
- GST math (regular shops): taxable value = quantity × unit price; tax = taxable value × rate, rounded per line; line total = taxable value + tax. Intra-state (CGST + SGST: CGST = floor(tax / 2), SGST = the rest, so an odd paisa goes to SGST; an accountant confirms this at gate G1) or inter-state (IGST) is decided by comparing the shop's state code with the customer's state code. The customer's state is optional, so the default is intra-state, and the bill says "state not set" when it's missing.

## 6. Bill numbering (L6)
- Format: `<prefix>/<FY>/<number>`, for example `KB/2026-27/0001`. The prefix is set by the shop.
- The number increases by 1 for each **issued** bill in a financial year (April to March). It is assigned when the bill is saved, inside the same transaction as the ledger entry. A bill that is reversed keeps its number and is marked **cancelled** with a credit note reference. A number is never reused.
- Cancelled bills still appear in the sequence, so a gap can't appear unexplained.

## Checks (built 29 Nov)
- `src/domain/domain.test.ts`: `formatINR` in paise (0, 500, 123450, 12345678, 12000000, negative, non-integer refused); the number words above map to exact paise values; units convert to base units; tax splits CGST/SGST with the odd paisa on SGST; a missing rate gives "tax not set" and never a default; tax config has `source` and `verifiedOn` for every value.
- `src/config/tax.ts`: `taxConfigVerified()` is false until a person fills `verifiedOn` (gate G1).
- **Not built yet:** the 180-day age check on `verifiedOn`. It belongs in `scripts/gate.mjs` and runs at release.
- Human: accountant confirms the thresholds and composition rules (gate G1).

## Grammar for number words (review fix, 29 Nov)
A phrase is a run of groups with strictly descending scales. Each group is `paune? multiplier? scale`. The first group may omit the multiplier ("sau" = 100); later groups must have one. A fraction word must sit directly before a scale. A plain number 1–99 may end the phrase ("ek sau das" = 110). Anything else (for example "sawa do sau", "hazaar lakh", "do teen sau", "sau sau", "lakh sau", "dhai do") is refused and the parser asks. Tests: `src/domain/numberWords.grammar.test.ts`.
