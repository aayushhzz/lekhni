// Review fix: the strict grammar. Each refused phrase here was a verified money bug.
import { describe, expect, it } from "vitest";
import { wordsToPaise } from "./numberWords";

describe("phrases that are not exact amounts return null (the parser then asks)", () => {
  it.each([
    "sawa do sau", "sawa teen sau", "dhai do", "do teen sau", "sau sau", "hazaar lakh", "lakh hazaar",
    "do hazaar teen hazaar", "do sau paune", "lakh sau", "paune", "dedh", "ek lakh sau", "do das sau", "do das",
    "dedh sau pachas", "dhai hazaar do sau", "paune do sau das", "ek hazaar paune do sau", "dedh lakh pachas hazaar",
  ])("refuses %s", (text) => {
    expect(wordsToPaise(text)).toBeNull();
  });
});

describe("well-formed phrases still convert", () => {
  it.each([
    ["sawa lakh", 12500000], ["ek sau das", 11000], ["eik sau", 10000], ["do sau das", 21000], ["paune sau", 7500],
    ["hazaar do sau", 120000], ["paune do", 175], ["lakh das", 10001000], ["dedh sau", 15000],
    ["\u0921\u0947\u095d सौ", 15000], ["एक \u0939\u095b\u093e\u0930", 100000],
  ])("%s = %i paise", (text, paise) => {
    expect(wordsToPaise(text)).toBe(paise);
  });
});
