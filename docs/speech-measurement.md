# Speech provider measurement (K06 §4)

Status: **TEMPLATE. Not measured. No provider chosen.** Every `____` is filled in by the founder from real recordings. Do not copy numbers from elsewhere into this file.

The default until this is filled in: on-device speech (`src/voice/browser.ts`) with typing always available. The cloud path (`src/voice/cloud.ts`) is a stub that is off and holds no key.

## 1. Who and what
- Shopkeepers recorded: `__` (target 5)
- Consent recorded for each (written or spoken, stored by the founder, not in this repo): [ ] yes
- Recording place: real counter, radio on: [ ] yes
- Phrases: 20 per shopkeeper, taken from the parser set (`evals/scenarios/parse/`). Demo phrases only, no real customer names.
- Recording device and date: `____`
- Audio storage: recordings are kept only by the founder for this measurement, not in the repo or the app. Delete after scoring. Note the deletion date: `____`

## 2. Providers compared
| Provider | Type | Hindi/Hinglish support checked | Data-retention setting offered | Price per minute (quoted, dated) |
|---|---|---|---|---|
| On-device (Web Speech API, `hi-IN`) | on-device | ____ | n/a | ₹0 |
| ____ | cloud | ____ | ____ | ____ |
| ____ | cloud | ____ | ____ | ____ |

Provider price and retention terms are checked on the provider's own page on the day of the test. Record the URL and the date.

## 3. Results (fill in)
Same recordings for every provider.

| Metric | On-device | Provider A | Provider B |
|---|---|---|---|
| Word error rate, item and number words | ____ % | ____ % | ____ % |
| Parser pass rate on transcripts (of 100 phrases) | ____ / 100 | ____ / 100 | ____ / 100 |
| Median latency, release to text (3G-like link, ₹8,000 Android) | ____ s | ____ s | ____ s |
| 95th percentile latency | ____ s | ____ s | ____ s |
| Silence / empty transcripts (count of 100) | ____ | ____ | ____ |
| Cost per shop per day at 30 commands × 4 s | ₹____ | ₹____ | ₹0 |

Cost check: the budget is ≤ ₹3 per shop per day (K06 §3). Cost per day = 30 × 4 s = 120 s = 2 min of audio, times the per-minute price.

## 4. Decision rule (from K06 §4)
Pick the cheapest provider where:
1. Its parser pass rate is within 3 points of the best pass rate, and
2. Its median latency is under 3 seconds.

Decision: `____` (provider name, or "stay on-device")
Date decided: `____`
Decided by: `____`

## 5. After the decision
- Set `lowConfidenceBelow` in the voice options from the measured confidence spread (currently 0.7, a placeholder).
- Write the provider contract, including the no-retention setting, before the pilot (K06 §6).
- Add the audio notice in the app ("audio is sent to the speech provider to convert it to text").
- Turn on the cloud path only through a spec change, and only after the cap has been checked with the real price.
- Update `docs/HANDOFF.md` and `docs/DECISIONS.md` §8 with the decision.

## 6. Not decided here
- The cloud provider and its API key. No key is added to this repo until a provider is chosen.
- The per-shop daily cap value. It is set in config from the decision above (currently a test value only).
