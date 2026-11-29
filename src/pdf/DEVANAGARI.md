# Devanagari check for the bill PDF (K07 §3)

Result: **pass for the bill as built**, checked by three things.

1. **Code-point coverage (automated, `src/pdf/billPdf.test.ts`).** The bundled font,
   `fonts/NotoSansDevanagari_400Regular.ttf` (Noto Sans Devanagari, SIL OFL 1.1, see `fonts/OFL.txt`),
   has a glyph for every character of the Hindi shop name, the Hindi customer name and the Hindi item
   name, and for the `₹` sign. `renderBillPdf` refuses to draw a character the font cannot draw.
2. **Shaping (automated).** The fontkit shaper output for the Hindi names has no `.notdef` (glyph 0).
3. **Visual (one-off, not automated).** A bill with a Hindi shop name, a Hindi customer name and Hindi
   item names was rendered and rasterised with macOS PDFKit. The Devanagari glyphs, matras and
   conjuncts (for example "शर्मा", "र्मा", "भंडार") came out correct.

## Found on the way

- **fontkit needs a `regeneratorRuntime` global for its Indic shaper.** Without it, any Devanagari
  line throws `ReferenceError: regeneratorRuntime is not defined`. Fixed by importing
  `regenerator-runtime/runtime.js` before fontkit in `billPdf.ts`. The app must keep that import
  first if the PDF module is ever split or re-bundled.
- The bill text is laid out in order with no bidi or reordering. Devanagari is left-to-right, so
  this is fine for Hindi. Mixed Hindi and English on one line has not been checked beyond the
  one bill above.

## Not verified

- Printing on a real phone, or in a mobile browser's PDF viewer (only macOS PDFKit was used).
- Long Hindi item names beyond the wrap tests in `billPdf.test.ts`.
- A bill with a Hindi name on a second page.
- Whether the Noto font subset is accepted by every viewer (WhatsApp preview, Android viewer).
