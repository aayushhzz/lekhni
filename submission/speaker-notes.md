# Lekhni: speaker notes

Deck: `lekhni-pitch.pptx` (11 slides: cover, problem, market, competitors, voice, how, product, CA and tax, built, risks, live demo). Repo: https://github.com/aayushhzz/lekhni . The deck supports the live demo; switch to the app at slide 11.

Before going on stage: `npm run dev` or open https://lekhni.aayushacc5.workers.dev, load the sample shop ("Open full demo"). The hosted app runs on rules; the AI advisor needs a local Ollama. Say so if asked.

## Slide cues
- How it works (slide 6): point at the read-back on the screenshot; nothing is saved until the owner says yes.
- The product (slide 7): do the ask live ("Who owes me the most?"), then show the day summary.
- CA and tax (slide 8): open the CA & Tax tab, read the net GST payable and the "tax not set" warning, then ask "Who should I follow up with today?". This replaces the advisor step in the collections segment below, so the demo stays about 2:30.

## Live demo (about 2:30)

**0:00-0:20, who.** "A B2B trader sells on credit and waits for money. Payments take 73 days on average against a 45-day legal limit (Recordent, a vendor sample). The sample shop here is Mehta Electricals, illustrative."

**0:20-1:20, core task by voice, end to end.**
1. Press the mic, or dictate with Wispr Flow into the box: "Patel Contractors ko 5 packet wire udhaar".
2. Lekhni reads the entry back and waits. Point out that nothing is saved yet.
3. Say "haan". The credit sale is saved and a bill number appears.
4. If the item has no tax rate, point at "tax not set". Rates only come from the shop's own item table.
5. Optional: give an unclear amount and show that it asks instead of guessing.

**1:20-2:10, collections view.** Open the Morning briefing and cash-shortage radar: Rs 50,000 supplier bill due in 3 days against Rs 15,000 cash is a Rs 35,000 shortfall, with the sums shown (demo data). Ask "What should I do?" and show the advisor naming one client to remind. Draft a reminder: the owner taps send, nothing goes out automatically. Save a promised date and watch the Promised figure update.

**2:10-2:30, close.** "Every number comes from the ledger. Every money entry waits for the owner's yes."

**If something fails:** voice down, type the same sentence. AI off, the advisor shows Verified Rules, say so. Wrong figure: show undo, a reversal entry.

**Do not say:** that Lekhni files GST, "GST-ready" on a bill with no rate, that competitors lack voice, or anything about a working WhatsApp or email inbox (not built).

## Mentor questions

**Which parts did you build ourselves?** The ledger (integer paise, append-only, reversals), the Hindi/Hinglish/English number grammar and parser, the confirmation engine, billing with gapless bill numbers, voice navigation, the advisor and collections follow-ups, and the dictation handling for push-to-talk and Wispr Flow. We use open models for speech and an optional local LLM for advice. 1,415 unit tests and 224 eval scenarios pass.

**What if the voice or AI service fails?** Typing always works. The rules-based parser runs without a network or model, and the app says so. Money never depends on a model: nothing saves until the user confirms, and undo is a reversal entry.

**Who is the user?** A B2B trader, wholesaler or service contractor who sells on credit and keeps the books by hand. Not a kirana counter. What we don't know yet: speech accuracy on real shop audio is not measured, and we have no count of traders who sell on credit.

## Likely jury questions

- **Market size?** The figures on slide 3 are totals (1.67 crore active GST taxpayers, 7.34 crore establishments, 5.70 crore Udyam registrations). We have not sized how many sell on credit.
- **Competitors?** Khatabook and OkCredit cover reminders and ledgers. We found no voice entry on Khatabook's site; OkCredit's is not verified. Not finding a feature is not proof it is missing.
- **Does it file GST?** No. It makes bills with CGST/SGST where the shop's item table has a rate, otherwise "tax not set".
- **Privacy?** Phone numbers need recorded consent, names and numbers are never logged, audio is not stored.
- **Does it work on a phone?** It runs in a phone browser. The AI advisor is local-only for now, so a phone uses the rule-based path.
