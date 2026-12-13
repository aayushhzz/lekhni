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
| K15 | [WhatsApp: share links, then Business API](K15-whatsapp.md) | agent + founder | K07, K10, K16 | A: 3 h, B: 6 h + approvals |
| K16 | [Contact sync (user-picked import)](K16-contact-sync.md) | agent | K03, K10, K11 | 4 h |
| K17 | [Polish and revamp of rough edges](K17-polish-and-revamp.md) | agent | K08, K15, K16 | 6 h |
| K18 | [Voice-native UI (everything by voice)](K18-voice-native-ui.md) | agent + founder | K05, K06, K08, K17 | 10 h |
| K19 | [Morning briefing](K19-morning-briefing.md) | agent | K03, K05 | 3 h |
| K20 | [Talk to your business (ask)](K20-talk-to-your-business.md) | agent | K03, K04, K05, K19 | 4 h |
| K21 | [Collections workflow](K21-collections-workflow.md) | agent | K07, K10, K11, K15, K19 | 4 h |
| K22 | [Problem detection and demo flow](K22-problem-detection.md) | agent | K19, K21 | 3 h |
| K23 | [Business advisor (context-aware suggestions)](K23-business-advisor.md) | agent | K05, K19, K20, K21, K22 | 5 h |
| K24 | [Voice session state machine and safe confirm guards](K24-voice-session-machine.md) | agent | K05, K06, K18 | 2 h |
| K25 | [Unified voice command registry and voicenav eval tier](K25-voice-command-registry.md) | agent | K04, K18, K24 | 3 h |
| K26 | [Single-canvas voice stage UI and quiet non-voice fallback](K26-single-canvas-voice-stage.md) | agent | K08, K14, K17, K24, K25 | 4 h |
| K27 | [SMB presets and generalised onboarding](K27-smb-presets-and-onboarding.md) | agent | K02, K03, K08, K10, K24–K26 | 3 h |
| K28 | [Local model routing and Kokoro-82M voice server](K28-local-model-routing-and-voice.md) | agent | K06, K20, K23 | 3 h |
| K29 | [Voice-First SMB Command Center UI](K29-smb-command-center-ui.md) | agent | K19–K28 | 4 h |
| K30 | [Voice entry for cash, payables and promises](K30-voice-cash-payable-promise.md) | agent | K21, K22, K24, K25, K29 | 3 h |

## Build order
```
K01 ─► K02 ─┬─► K03 ─┬─► K05 ─► K07 ─► K08 ─► K12 (pilot)
            │        │         ▲
            │        └─► K09 ─┤  K10 ─┤  K11 (before pilot)
            └─► K04 ─────────┘ K06 (speech measurement, founder-run, in parallel)
K13 harness is built alongside K03 and runs on every step.
```

Critical path: K02 → K03 → K04 → K05 → K07 → K08 → K12. Start K06 measurement and the accountant and lawyer reviews now, since they run on calendar time, not build time.

## Post-pilot track (K15–K17)
K16 (contacts) and K17 §1–§3, §6 (P1 items) come first, then K15 Phase A (`wa.me` links). K18 (voice-native UI) follows K17's P1 items and builds on K15/K16 for messages and contacts. K15 Phase B (Business API) waits for gate G7 and the pilot's answer on cost.

Voice-native stage track (refines K18): `K24 (session state machine) ─► K25 (command registry + voicenav evals) ─► K26 (single-canvas UI + quiet non-voice fallback)`.

Business-intelligence track (after K08): K19 → K20 and K21 (independent) → K22 → K23 (advisor, built on all of them), where K22 also holds the five-step demo scenario. None of it changes L1–L8: reads are pure, and no reminder is sent without an owner's tap.

## Cut line
If the MVP is late at a 2-week mark: keep K04, K05, K03, K07 (basic PDF), K09 (basic outbox). Defer the item table UI, the family roles, and UPI QR. Never cut L1–L8 (DECISIONS §7).

## Conventions
- "Done" = every item under the spec's **Checks** passes, `npm test` is green, and the commit message has the latest eval line.
- Money is integer paise everywhere. A test that shows a float money value is a failing test.
- A spec change is made in the same commit as the code that depends on it.
