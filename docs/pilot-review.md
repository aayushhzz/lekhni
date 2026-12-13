# Pilot exit review (K12 §7)

Written at the end of week 4. Decide Go, Keep iterating, or Stop, on the measures in K12 §3 and the price test in K12 §4. Fill in the numbers from `node scripts/pilot.mjs review --export FILE --week 4` and `measures`. Do not write a number that the tool did not print.

## 1. Inputs
- Export file used: ____________________ (shop codes only)
- Log checked with `check` on: ____________________ (date)
- Shops recruited: ____ of 10. Shops still active at week 4: ____ of 10.

## 2. The rules

**Go** needs all three (K12 §7):
| Rule | Required | Result |
|---|---|---|
| Shops active daily (5 or more entries on 5 of 7 days, week 4) | 7 or more | [ ] met  [ ] not met |
| Unexplained paper-book mismatch rupees | zero | [ ] met  [ ] not met |
| Shops paying at the chosen price | 3 or more | [ ] met  [ ] not met |

**Stop** (proposed, not in K12. The founder confirms it or changes it before week 4 ends. It is set in `EXIT_RULES` in `scripts/pilot/lib.mjs`):
- 3 or fewer shops active daily, and 1 or fewer shops paying.

**Keep iterating**: any outcome that is neither Go nor Stop.

**Incomplete**: no price-test record exists yet. No decision is made.

The checker's Go rule is the K12 §7 rule. The Stop band is a proposal. Read the two as separate things.

## 3. Measures at week 4 (copy from `measures`)
| Measure | Target | Actual | Status |
|---|---|---|---|
| Shops with 5+ entries on 5 of 7 days | 7 of 10 | | |
| Median time to record a sale (voice) | under 15 s | | |
| Median time to record a sale (typing) | under 30 s | | |
| Parser pass rate on real phrases | at least 90% | | |
| Entries reversed | under 2% | | |
| Unexplained paper-book mismatch | zero by week 4 | | |
| Shops still active | 8 of 10 | | |
| Shops willing to pay ₹99 or more | 6 of 10 say yes | | |
| Shops paying | 3 | | |
| Read-back changed by the shop (tracked) | no target | | INFO |

## 4. Price test (K12 §4)
- Choices: pay ₹99 ____ · pay ₹199 ____ · free (50 entries a month) ____
- Paying shops: ____ of ____, at the price ____
- Reasons recorded (coded, no names): ____________________

## 5. What the evidence shows
- Daily use: ____________________
- Money trust (mismatches and reversals): ____________________
- Parser (phrases the shops corrected, to add as K04 scenarios): ____________________
- Support requests, by area: ____________________
- Sales channel tested (K12 §5): ____________________

## 6. Decision
- Decision: [ ] GO  [ ] KEEP ITERATING  [ ] STOP  [ ] INCOMPLETE
- Checker output (paste the `review` output): ____________________
- If KEEP or STOP, the next step and its owner: ____________________
- Decided by: ____________________  Date: ____________________

Shop names and phone numbers are never written in this file. Shops are referred to by code only.

## G7: WhatsApp Business API (K15 Phase B only)
Needed before Phase B ships. Phase A (wa.me links from the shop's own WhatsApp) does not need it.
- [ ] PASSED: WhatsApp templates approved and API pricing checked on ____ (date)
