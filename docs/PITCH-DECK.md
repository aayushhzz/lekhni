# Lekhni: pitch deck (text for the PDF)

## 1. Problem and solution

**Problem.** A kirana (neighbourhood grocery) owner keeps credit (udhaar) in a paper notebook. Regular customers buy now and pay later. Owners forget balances, disputes start, and cash leaks out. A GST-ready bill takes time to write by hand and is often wrong. Typing on a phone is slow for owners who think and speak in Hindi or Hinglish.

**Solution.** Lekhni is a voice-first khata (credit ledger) and billing app. The owner speaks or types a sale, a credit or a payment in Hindi, Hinglish or English. Lekhni reads it back, asks when unsure, and saves the entry only after the owner confirms. It then issues a GST-ready bill with a UPI payment link.

**What makes it safe to use.**
- The parser never guesses an amount, customer or item. It asks instead.
- Every money entry is read back and confirmed by the owner. There is no auto-confirm.
- The ledger is append-only. A mistake is undone with a reversal entry, never an edit.
- Money is stored as integer paise, never as a decimal.

## 2. Who it is for

- **Users:** owners and staff of kirana shops in India who run credit for regular customers, and who mostly speak Hindi or Hinglish.
- **Market size:** about 13 million kirana stores in India (1.3 crore, the Invest India estimate). Published estimates range from about 10 to 20 million, and there is no single official census. Kirana shops are still about 91% of the grocery market, per press reports.
- **Why they would switch:** the app works in the language they speak, starts without an account, works without a computer, and writes the bill in the same step as the entry.
- **Who pays:** the shop owner. Pricing is not yet decided and will be tested with the first shops.

## 3. What it depends on

- **On-device Hindi-Hinglish speech model (in the browser)**, for speech to text. If it stops, typing still works. Voice is optional.
- **edge-tts voice server (Microsoft's free neural voices, in the Docker image)**, for spoken replies. If it stops, the app shows text only. No key is needed to start.
- **Local AI model (Ollama, optional, off by default)**, for free-form requests in the AI bar. If it is unavailable, the rule-based parser handles the core commands.
- **Cloudflare Workers**, for hosting the web app. The same app runs from one Docker command anywhere.
- **UPI**, for the payment link on the bill. If UPI is unavailable, the bill still shows the amount and bill number.

**What never depends on an outside service:** the ledger, the parser, the bill arithmetic and the GST line maths. These run in the app and are tested.

**Tax settings:** tax rates come only from the shop's own item table. A missing rate is marked "tax not set", never invented. A chartered accountant must verify the tax configuration before real use.

**Privacy:** a customer's phone number is stored only with recorded consent. Phone numbers and names are not written to logs.

**Tests today:** 734 unit tests pass. The parser passes 34 of 34 evaluation cases, and the conversation flow passes 13 of 13.

## 4. Launch plan

**First users (months 1 to 2).** Start with 5 to 10 kirana shops in one neighbourhood. Reach them through the owner's own network and local trader groups. Sit with each owner for a week, and record what they type and say.

**What we measure.**
- Entries made per day
- Time to write a bill, before and after Lekhni
- How often the owner corrects a read-back (the parser's mistake rate)
- How many customers the owner adds to the khata

**Growth (months 3 to 6).** Ask the first owners to refer one neighbouring shop each. Add the features they ask for most, starting with the item table and the bill history.

**Risks and how we handle them.**
- Wrong tax data: the accountant review is a launch gate, and missing rates are never guessed.
- Customer privacy: consent is recorded before a phone number is stored.
- Owner trust: the ledger never deletes a line, so every change can be traced.
- Service costs: the core app needs no paid service.

## Links

- Code: https://github.com/aayushhzz/lekhni
- Live app: https://lekhni.aayushacc5.workers.dev
- Demo video: [ADD YOUTUBE LINK HERE]
