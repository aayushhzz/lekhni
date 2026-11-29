# K01 — Scope and decisions

**Goal:** agree what the MVP is and is not, before any code. The full reasoning and the locked decisions are in [../docs/DECISIONS.md](../docs/DECISIONS.md). This spec is the short version the build follows.
**Owner:** founder decides, agent records. **Budget:** done (29 Nov).

## 1. MVP definition (done means all of these work for one real shop)
1. Sign in by phone OTP and set up the shop (K10).
2. Record a sale by voice or text, read it back, confirm it (K04, K05, K06).
3. Record a credit sale to a named customer, and see the balance (K03).
4. Record a payment, and undo a mistake by reversal (K03 §3).
5. Issue a numbered bill, and share it as PDF or text (K07).
6. See today's total and the owed-money list (K08).
7. Keep working offline and sync later (K09).
8. Pass the gates in K12 §2.

## 2. Not in MVP
Full GST filing, stock counts, lending, in-app payment collection, WhatsApp API, purchase bills, multi-branch, native store apps, and any AI that decides an amount or a tax rate.

## 3. Locked decisions (from DECISIONS §7; changing one needs a spec change)
- L1 integer paise · L2 append-only ledger · L3 every money write confirmed · L4 never guess · L5 tax from the shop's table only · L6 gapless bill numbers · L7 typing always works · L8 consent for customer phone numbers.

## 4. Open decisions and their owners
| Decision | Owner | Resolved by |
|---|---|---|
| Speech provider | founder | K06 §4 measurement |
| OTP and SMS provider | founder | before K10 build |
| Hosting | founder | before K09 server |
| Pricing (₹99 / ₹199 / free limit) | founder | K12 §4 price test |
| Tax thresholds and composition rules | accountant | G1 |
| Processor agreement and consent text | lawyer | G2 |
| WhatsApp API | founder | after pilot |

## 5. Name
"Lekhni" (Hindi for pen) is chosen. Before any public use, check the IP India trademark register, the Play Store and App Store, and domain availability. Not a blocker for building.

## 6. Checks
- The MVP list in §1 maps to acceptance tests in K13 §1 (conversation evals) and the pilot measures (K12 §3). Every item has at least one test.
