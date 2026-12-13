# K14 — Final-Product Design, Zero-Friction Onboarding & Conversational Voice AI

**Goal:** elevate Lekhni from a functional test UI into a high-craft, voice-first Indian kirana product with unmistakable visual taste, one-step onboarding, and natural spoken AI responses — without ever compromising hard rules L1–L8.
**Depends on:** K08, K06, K12 (pilot learnings). **Status:** planned for post-pilot / final product build. Voice behaviour and layout are refined by [K18](K18-voice-native-ui.md), which wins on any conflict.

---

## 1. Visual Craft & Taste Direction (Anti-Slop Standard)
Follow structured art-direction guardrails (inspired by `Leonxlnx/taste-skill` and `frontend-ui-engineering`):
- **Design Read:** *Modern Indian Ledger / Editorial Counter* — warm archival paper (`#FAF8F4`), deep charcoal ink (`#171715`), forest-emerald ledger accent (`#0F5C45`), terracotta debt (`#B84A27`), cobalt advance (`#1E4E8C`). Zero generic purple gradients, zero heavy drop shadows, zero stock card grids.
- **Typography:** Crisp pairing of geometric sans + `Noto Sans Devanagari` with `tabular-nums` on every money column, clear heading hierarchy (`h1` → `h2` → body → caption), and 18px+ readable body copy at counter arm's length.
- **Responsive Architecture:**
  - **Mobile counter (360–639 px):** one-handed thumb-zone dock (mic + composer pinned cleanly above the keyboard, zero horizontal scroll, 48 px+ tap targets).
  - **Tablet / Laptop owner view (960 px+):** persistent left navigation rail + wide split workspace (live voice conversation beside khata/daily totals).
- **Motion & Tactility:** Restraint over spectacle — crisp 120–160 ms transitions, live voice-waveform feedback while listening/speaking, haptic tick on confirmed ledger writes.

## 2. One-Step Onboarding & Inventory Upload
Shopkeepers must reach their first sale in **under 30 seconds** without filling repetitive forms:
1. **Single required question:** Shop Name only. Everything else (address, phone, UPI ID, bill prefix, GSTIN/state) lives in a collapsed optional section and can be added later.
2. **One-tap Inventory Setup:**
   - **CSV / JSON / photo-bill upload** (`name, unit, mrp, tax%, hsn`) to bulk-import an existing catalog in one action.
   - **One-tap Kirana Starter Pack** (common staples with editable MRP-inclusive defaults) so voice billing works immediately on day 1.
3. **MRP-Inclusive & Suggested GST Handling (Preserving L5):**
   - Retail kirana items are priced at **MRP (GST-inclusive)**; shopkeepers should never have to manually back-calculate pre-tax rates.
   - For GST-registered (`regular`) shops, the app may fetch/suggest standard HSN codes and GST slabs from a verified reference lookup, **but the shopkeeper always reviews and confirms them in one tap before they are saved to the shop's item table (L5 — never auto-applied silently)**.
   - Unregistered and composition shops never see GSTIN, HSN, or tax-rate clutter.

## 3. Conversational Voice-First AI Experience
Lekhni should feel like talking to a sharp, trustworthy munim (bookkeeper), not typing into a form:
- **Spoken Agent Responses (Default On):** Every agent reply and read-back is spoken aloud in natural Hindi (`hi-IN`), Hinglish, or Indian English (`en-IN`) via Web Speech synthesis (and upgraded to low-latency Indian neural TTS such as Sarvam / Cartesia / Google Cloud TTS after K06 measurement), with an instant Mute/Unmute toggle and per-message replay.
- **Full-Duplex / Hands-Free Counter Mode:** Tap-to-talk (and optional wake/hold-to-talk), barge-in cancellation (tapping mic immediately stops TTS playback), live animated speaking/listening waveform, and Enter-to-send keyboard fallback (L7).
- **Contextual Tap Controls for Every Pending State:** Every clarification (`confirm`, `ask_credit`, `pick_customer`, `new_customer`, `new_item`, `ask_unit`, `ask_amount`) renders large, one-tap contextual buttons (`Haan` / `Nahi`, `Udhaar` / `Cash`, candidate customer cards, `Cancel`) directly in the conversation stream so the shopkeeper never gets stuck or forced to type.
- **Guided Starter Prompts:** Empty chat and home states offer one-tap example phrases in the active language.

## 4. Checks (Final Product Gate)
- First-run onboarding completed in ≤ 2 taps + shop name (or 1 CSV upload) at `360 × 780` and `1280 × 800`.
- Agent replies speak aloud automatically when Voice is enabled and silence immediately on Mute or Mic tap.
- Zero horizontal overflow at `320 px`, `360 px`, `768 px`, `1024 px`, and `1440 px`.
- Lighthouse Performance & Accessibility ≥ 90; home first-load JS stays ≤ 150 kB gzipped (K08 §4).
- All ledger invariants (I1–I9), safety checks (S1–S5), and hard rules (L1–L8) remain 100% green.
