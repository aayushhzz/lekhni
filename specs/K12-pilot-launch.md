# K12 — Pilot and launch

**Goal:** prove with 10 real shops that the app is used daily, that it saves them time, and that the money numbers are right. Learn whether they would pay.
**Depends on:** K04–K11 working end to end. **Budget:** 3 weeks calendar time, about 6 hours of founder time per week after setup.

## 1. Pilot design
- **Size:** 10 shops in one locality (one market area). Chosen for daily visits, not for size.
- **Duration:** 4 weeks. Free in weeks 1 to 2, then the price test in weeks 3 to 4 (see §4).
- **Support:** the founder visits each shop on day 1 (setup and first 10 sales together), then on day 3 and day 10, and anytime by phone. Every support request is logged, with the question, because each one is a product gap.
- **Data:** each shop's khata is real data. The shop keeps its paper book in parallel for the first two weeks, and the team compares totals at each visit. Any difference is logged as a bug with the amount.

## 2. Gates before the first shop uses it (all required)
- G1: K02 tax config verified by a chartered accountant, with dates in config.
- G2: K11 processor agreement and consent text reviewed by a lawyer.
- G3: K07 UPI link format checked against current NPCI documentation.
- G4: K06 speech measurement done (`docs/speech-measurement.md`), provider chosen.
- G5: K13 harness gate green on the release build.
- G6: K09 offline test on a real phone (airplane mode), passed.

## 3. Measures (weekly, for each shop and in total)
| Measure | Target by week 4 | Why |
|---|---|---|
| Shops with at least 5 entries on 5 of 7 days | 7 of 10 | Daily use is the whole business |
| Median time to record a sale (voice) | under 15 seconds | Counter speed |
| Median time to record a sale (typing) | under 30 seconds | Fallback must still be usable |
| Read-back changed by the shop before yes | tracked, no target | Shows how often voice is wrong; feeds K04 scenarios |
| Parser pass rate on real phrases recorded in pilot | at least 90% | Quality of the core |
| Entries that were wrong and had to be reversed | under 2% | Money trust |
| Khata balance mismatches against the paper book (count and rupees) | zero unexplained rupees by week 4 | Accuracy |
| Shops still active at week 4 | 8 of 10 | Retention |
| Shops willing to pay ₹99 or more per month | 6 of 10 say yes, and 3 pay | Willingness to pay |

## 4. Price test
- Weeks 1–2: free.
- Week 3: each shop sees the monthly fee. Shops choose: pay ₹99, pay ₹199, or stay free with the limit of 50 entries per month. Record each choice and the reason.
- Pricing decision made only after this data. The hypothesis in DECISIONS §6 is tested, not assumed.

## 5. Sales channel to test (one per pilot, to learn which works)
- Founder visits (default).
- A distributor's salesman who visits the shops introduces it and gets a referral fee per active shop (test in week 3 with one salesman, if the distributor agrees).
- Not to be tested in pilot: paid ads. The target is a shop that is already visited.

## 6. Market-size claims
- Every number in the deck or pitch (store count, market value) comes with a source and a date. The target-market size (GST-registered B2B traders and wholesalers) is checked against a current published source before use. Until checked, the deck says "millions of kirana stores" and nothing more precise.

## 7. Pilot exit review (end of week 4)
- Go, keep iterating, or stop, decided on the measures in §3 and the price test in §4. The decision and its evidence are written in `docs/pilot-review.md`.
- "Go" needs at least: 7 shops active daily, zero unexplained money mismatches, and 3 paying shops at the chosen price.
