# Lekhni — Evaluation Round 1 Pitch Deck

**Speak a sale in 3 seconds. Hear cash-flow risks before they hit.**  
Voice-first accounts, GST-ready billing, and 100% local AI financial intelligence for Indian SMBs — zero cloud API keys.

---

## 1. Problem & Market Opportunity (25%)

### Who Exactly Our User Is
- **Anchor Persona:** Small Indian B2B Traders & Wholesalers (e.g., *Mehta Electricals & Hardware Supply* — ₹10–15L/month turnover, 25–50 regular B2B clients/contractors, 15–30 day credit terms, GST-registered, fixed supplier payables).
- **Horizontal Generalisation (built-in 3 presets):** The exact same engine powers **Service / Contractors** (*Apex Print & Signage Studio*) and **Retail / Kirana** (*Sharma Kirana & General Store*).

### The Specific Pain Point & Cost
- **Frequency:** 15–40 credit/cash transactions and follow-ups every single day while hands are busy at the godown, counter, or client site.
- **Cost:**
  - ₹30,000–₹80,000 stuck in 30+ day overdue receivables right when a ₹50,000 distributor bill is due.
  - 45–60 minutes/day lost reconciling paper bahi-khata / WhatsApp notes into Tally or manual GST invoices.
  - Disputes and awkward collection calls without exact invoice history.
- **Real User Evidence *(insert field interview quotes before presenting)*:** `[Add N trader/SMB interviews: X/N track credit in notebooks/WhatsApp; Y/N faced a supplier cash crunch from overdue clients in the last 90 days.]`

### Market Size
- **~63M MSMEs in India** (Ministry of MSME Annual Report), with wholesale/retail trade and local services forming the largest share.
- **Beachhead SAM:** 1M+ credit-heavy GST-registered traders & local service SMBs × ₹299/month = **₹358 Cr/year** serviceable market before retail expansion.

---

## 2. Competitive Edge & Adoption Potential (25%)

### How Users Solve This Today
| Alternative | Strength | Gap |
|---|---|---|
| Paper Khata / WhatsApp | Instant at counter | No cash-flow alerts, no GST invoices, frequent disputes |
| Khatabook / OkCredit | Mobile credit log | Manual form entry, no voice-native billing, no proactive cash-shortage radar |
| Tally / Vyapar / Zoho Books | Full accounting & GST | Desktop/menu-heavy; built for accountants, not hands-busy owners |
| **Lekhni** | **Voice-native + Local AI** | **3-sec voice billing + GST invoices + proactive cash-shortage & collections AI** |

### Why Switch & Why Voice Wins
- **3-second capture vs 45-second menus:** Owners think in Hindi/Hinglish/English; speaking *"Patel Contractors ko 5 packet wire udhaar"* works hands-free while dispatching goods.
- **15-second spoken morning triage:** Hearing yesterday’s sales, cash shortfall, and top overdue client aloud via **Kokoro-82M** beats scanning 4 tables.
- **Right tool per task:** Voice for capture, triage, and Q&A; quiet visual views (`Khata · Bills · Today`) + `[⌨]` keyboard for noisy markets and line-by-line invoice checks.

### Hard-to-Copy Moat
- **Trust by architecture:** Integer-paise math (zero floats), append-only reversal ledger (nothing deleted), mandatory read-back confirmation, PII never sent to any LLM.
- **Zero marginal AI cost:** 100% local open-weights stack — viable at ₹199–₹299/mo where cloud-LLM wrappers bleed API margin.
- **Distribution:** Wholesaler/distributor referral loops (1 distributor reaches 50–200 buyers) + CA/accountant channels.

### Realistic Adoption Trajectory
- **Months 1–2 (Pilot):** 10–15 SMBs in 1 local market cluster (founder-assisted onboarding).
- **Months 3–6:** 150–300 active SMBs via distributor/peer referrals (target: ≥ 5 entries/day).
- **Year 1:** 2,000–5,000 paying SMBs at ₹299/mo.

---

## 3. Technical Depth & Relevance (25%)

### What We Built Ourselves (Not a Chatbot Wrapper)
1. **Deterministic Financial Core (Pure TypeScript):** Integer-paise storage (`L1`), append-only reversal ledger (`L2`), gapless FY GST bill numbering (`L6`), DPDP Act 2023 consent-gated phones (`L8`).
2. **Voice-Native Engine (`K04–K06`, `K24–K26`):** On-device `Whisper-Hindi2Hinglish-Swift-ONNX` STT → deterministic Hindi/Hinglish/English number-word parser (never guesses `L4`) → `VoiceSessionMachine` (Living Orb, barge-in) → mandatory read-back (`L3`) → local **Kokoro-82M** neural TTS.
3. **Zero-Hallucination Local AI (`K19–K23`, `K28`):**
   - Pure code computes Morning Briefing, 3 factual health signals, Cash-Shortage Radar, and a **PII-free `ContextPack`** (IDs only).
   - Task-routed local models: `qwen3:4b-instruct` (deterministic JSON intent), `deepseek-r1:8b` (financial reasoning/advisor), `qwen3:8b` (multilingual Q&A), `nomic-embed-text` (semantic matching).
   - **Strict Verifier:** Drops any AI suggestion whose numbers don't match the `ContextPack` byte-for-byte or uses forbidden GST/loan/threat words, falling back to deterministic rules.
4. **Verified Quality:** **1,275 unit & property tests** + **201 eval scenarios** (`34/34` parse, `94/94` voice-nav, `30/30` advisor, `18/18` Q&A, `14/14` conversation, `5/5` collections, `5/5` E2E demo).

### End-to-End Voice Flow
1. *"Morning briefing"* / *"Cash check"* → spoken summary + ₹35,000 cash shortfall alert against Havells bill due in 3 days.
2. *"What should I do?"* → `deepseek-r1:8b` recommends reminding Patel Contractors (42 days overdue).
3. *"Remind Patel Contractors"* → pre-filled WhatsApp + UPI link + record *promised date* → Cash Radar recalculates live.
4. *"Patel Contractors ko 5 packet wire udhaar"* → spoken read-back → *"Haan"* → gapless GST invoice + updated ledger.

---

## 4. Risks, Fallbacks & What We Don’t Know Yet (25%)

| Risk | Engineered Fallback |
|---|---|
| **API / Cloud Cost** | **$0 API cost** — 100% local Ollama + Kokoro-82M + Whisper ONNX. Deterministic rules run even with zero model. |
| **Voice / Hinglish Accuracy** | Mandatory read-back confirm (`L3`), never guesses (`L4` → `clarify`), silent `[⌨]` keyboard + ghost chips. |
| **AI Hallucination on Money** | Models never compute figures or write to the ledger; byte-for-byte verifier drops mismatches and falls back to rules. |
| **Privacy & DPDP Consent** | Names/phones never sent to LLMs (`ContextPack` = IDs only), never logged; explicit consent required before saving phone or opening `wa.me`. |
| **GST / Tax Liability** | Rates & HSN come only from the business’s catalog; missing rate = `"tax not set"`, never guessed; no GST filing claims. |

### What We Don’t Know Yet
- Real-world Word Error Rate (WER) in noisy wholesale markets (requires 10-business field audio pilot).
- Preferred hardware split: phone-only WASM/deterministic mode vs counter-laptop running `deepseek-r1:8b`.
- Exact price elasticity (₹199 vs ₹499/mo across Trader vs Retail).
- Collections conversion rate: `wa.me` share from owner's own number vs paid WhatsApp Business API.
