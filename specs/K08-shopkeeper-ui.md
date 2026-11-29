# K08 — Shopkeeper UI

**Goal:** an app a shopkeeper can use one-handed, while serving customers, on a ₹8,000 Android phone, in Hindi, with almost no training.
**Depends on:** K05. **Budget:** 4 h. **Blocks:** K12 (pilot).

## 1. Principles
- **Counter-first:** the most common action (a sale) is one tap from the home screen, and the mic is the biggest control on screen.
- **Hindi by default**, with Hinglish and English one tap away. Every label has all three.
- **No menus deeper than two levels.** Each screen has one primary action.
- **Big targets:** 48 px minimum, text 18 px or larger. High contrast in light and dark.
- **Nothing is lost:** a half-typed sale survives a call, a screen lock or a restart.

## 2. Screens
1. **Home:** big mic button, a text box below it, today's total and a list of "who owes" (top 5). Three buttons: Khata, Bill, Aaj ka hisaab.
2. **Talk / command:** the transcript and the pending read-back card with **Haan** and **Nahi** as large buttons (the same as saying them). The read-back is also spoken aloud if the shop has voice on.
3. **Khata list:** customers sorted by balance, with search by name and a big "+ naya" button. Each row shows name and balance with a colour and the word "udhaar" or "advance".
4. **Customer detail:** balance at the top, entries newest first, a "Payment lo" (take payment) button and "Bill banao" button. Reversal is in each entry's menu, with the reason.
5. **Bill view:** the bill, share button, cancel button, and a "tax not set" banner when relevant.
6. **Setup (first run):** shop name, tax status, GSTIN and state (only if registered), UPI ID (optional), bill prefix, item table (add items with price and, if regular, HSN and tax rate).
7. **Daily total:** cash and credit sales, payments received, and the list of bills.

## 3. Interaction rules
- A typed or spoken sale that the parser can't read goes to a single clear question, never an error screen.
- Destructive actions (cancel bill, delete customer) need a second tap with the consequence written out.
- The keyboard never covers the read-back card. The mic and text box stay above the keyboard.
- Haptic feedback on a confirmed write (where the device supports it).

## 4. Devices and performance
- Test devices: a 2 GB RAM Android (Android 10 or 11), a mid-range Android 13, and a desktop browser at 1280 px for the owner's laptop.
- Mobile web app (PWA), installable from the browser, with a manifest and icons. No app-store build in MVP.
- First-load JS ≤ 150 kB gzip for the home screen. The speech and PDF code loads only when used.
- The app works fully offline after the first load (K09).

## 5. Accessibility
- Every control has a Hindi and English label for screen readers.
- Colour is never the only signal for debt or advance (the words are always there).
- Works with the phone's font size setting at the largest step.

## 6. Checks
- Browser pane at 360 × 780: complete a credit sale by voice-simulated text, read back, confirm, see it on the customer's page. No horizontal scroll.
- Lighthouse performance and accessibility scores ≥ 85 on the home screen (run once per release).
- Test with 3 real shopkeepers in the pilot (K12): time to record the first sale without help, and the number of taps. Targets in K12.
