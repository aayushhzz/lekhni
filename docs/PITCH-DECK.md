# Lekhni: pitch deck (text for the PDF)

Convert this to a PDF with one slide per section. Keep each slide's words as text; the judges read the text.

## 1. Problem and solution

**Problem.** A kirana shop owner keeps credit (udhaar) in a paper notebook. Customers pay later, and the owner forgets who owes what. Writing a GST-ready bill by hand takes time, and mistakes are common. Typing on a phone is slow for owners who think and speak in Hindi or Hinglish.

**Solution.** Lekhni is a voice-first khata (credit ledger) and billing app. The owner speaks or types a sale, a credit or a payment in Hindi, Hinglish or English, for example a sale to a named customer. Lekhni reads it back, asks when it is unsure, and saves a correct ledger entry. It then issues a GST-ready bill with a UPI payment link. Every money entry needs the owner's confirmation before it is saved.

## 2. Who it is for

- **Users:** owners and staff of kirana (neighbourhood grocery) shops in India, who run credit for regular customers.
- **Scale:** about 13 million kirana stores in India (1.3 crore, the Invest India estimate). Published estimates range from about 10 to 20 million, and no single official census exists. Each shop that keeps credit is a potential user. Figures are industry estimates, not a census.
- **Why they would switch:** the app works in the language they speak, needs no account to start, and does not need a computer.

## 3. What it depends on

- **Speech to text:** an on-device Hindi-Hinglish speech model that runs in the browser. Typing always works without it.
- **Speech output:** the edge-tts voice server in the Docker image, which uses Microsoft's free neural voices. If that service stops or gets costly, the app falls back to typing and on-screen text. Voice is optional.
- **AI assistant:** optional. It is off unless the owner runs a local model (Ollama). The app never needs a paid key to start.
- **Bills and tax:** tax rates come only from the shop's own item table. A missing rate is marked "tax not set", never invented. A chartered accountant must verify the tax settings before real use.
- **Hosting:** a static site on Cloudflare Workers, and a Docker image that anyone can run.
- **What happens if a service costs more or stops:** the core ledger, the parser and the billing run without any of these services. Only voice and AI features switch off.

## 4. Launch plan

- **First users:** start with 5 to 10 kirana shops in one neighbourhood, through the owner's own network and local trader groups. Sit with each owner for a week, and record what they type and say.
- **What we measure:** entries made per day, time to write a bill, and how often the owner confirms or corrects a read-back.
- **Growth:** add shops by referral from the first owners. Add more shop features once the first shops trust the ledger.
- **Risks we are handling:** consent before storing a customer's phone number, no money write without the owner's confirmation, and an audit trail for every entry.

## Links

- Code: https://github.com/aayushhzz/lekhni
- Live app: https://lekhni.aayushacc5.workers.dev
- Demo video: [ADD YOUTUBE LINK HERE]
