# Lekhni — build specs

Product reasoning and locked decisions: [../docs/DECISIONS.md](../docs/DECISIONS.md). Each spec below has goal, dependencies, budget, detailed requirements, and a **Checks** section that decides when the step is done.

| # | Spec | Owner | Depends on | Budget |
|---|---|---|---|---|
| K01 | [Scope and decisions](K01-scope-and-decisions.md) | founder | — | done |
| K02 | [Domain rules: money, units, khata, GST](K02-domain-rules.md) | agent + accountant | K01 | 1 h |
| K03 | [Data model and ledger](K03-ledger-data-model.md) | agent | K02 | 2 h |
| K13 | [Harness](K13-harness.md) | agent | — (built with K03) | 2 h |
| K04 | [Utterance parser](K04-parser.md) | agent | K02 | 3 h |
| K05 | [Conversation engine and confirmation](K05-engine-confirmation.md) | agent | K03, K04 | 3 h |
| K06 | [Voice input and speech provider](K06-voice-input.md) | agent + founder | K04 | 2 h |
| K07 | [Bills and sharing](K07-billing-sharing.md) | agent | K02, K03, K05 | 3 h |
| K08 | [Shopkeeper UI](K08-shopkeeper-ui.md) | agent | K05 | 4 h |
| K09 | [Offline-first and sync](K09-offline-sync.md) | agent | K03 | 3 h |
| K10 | [Sign-in and onboarding](K10-auth-onboarding.md) | agent | K03 | 2 h |
| K11 | [Privacy and security](K11-privacy-security.md) | agent + lawyer | K03, K09, K10 | 2 h + legal |
| K12 | [Pilot and launch](K12-pilot-launch.md) | founder | K04–K11 | 3 weeks |
| K14 | [Final-product design, onboarding & voice UX](K14-design-and-voice-ux.md) | agent + founder | K08, K06, K12 | post-pilot |

## Build order
```
K01 ─► K02 ─┬─► K03 ─┬─► K05 ─► K07 ─► K08 ─► K12 (pilot)
            │        │         ▲
            │        └─► K09 ─┤  K10 ─┤  K11 (before pilot)
            └─► K04 ─────────┘ K06 (speech measurement, founder-run, in parallel)
K13 harness is built alongside K03 and runs on every step.
```

Critical path: K02 → K03 → K04 → K05 → K07 → K08 → K12. Start K06 measurement and the accountant and lawyer reviews now, since they run on calendar time, not build time.

## Cut line
If the MVP is late at a 2-week mark: keep K04, K05, K03, K07 (basic PDF), K09 (basic outbox). Defer the item table UI, the family roles, and UPI QR. Never cut L1–L8 (DECISIONS §7).

## Conventions
- "Done" = every item under the spec's **Checks** passes, `npm test` is green, and the commit message has the latest eval line.
- Money is integer paise everywhere. A test that shows a float money value is a failing test.
- A spec change is made in the same commit as the code that depends on it.
