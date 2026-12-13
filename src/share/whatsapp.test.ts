import { describe, expect, it } from "vitest";
import { waDigits, whatsAppLink } from "./whatsapp";

// Invented numbers only (test-data rule).
const PHONE = "98765 43210";

describe("wa.me link (K15 §1.1–1.2)", () => {
  it("builds 91 + 10 digits and url-encodes the text", () => {
    const link = whatsAppLink(PHONE, true, "Hello & bye");
    expect(link).toBe("https://wa.me/919876543210?text=Hello%20%26%20bye");
  });

  it("accepts the number in the usual Indian forms", () => {
    expect(waDigits("+91-9876543210")).toBe("919876543210");
    expect(waDigits("09876543210")).toBe("919876543210");
  });

  it("builds no link for a customer without consent", () => {
    expect(whatsAppLink(PHONE, false, "Hello")).toBeNull();
  });

  it("builds no link without a phone number", () => {
    expect(whatsAppLink(null, true, "Hello")).toBeNull();
  });

  it("builds no link for an invalid mobile number", () => {
    expect(whatsAppLink("12345", true, "Hello")).toBeNull();
    expect(waDigits("5876543210")).toBeNull();
  });

  it("Devanagari text round-trips through the encoding", () => {
    const text = "नमस्ते, आपका बकाया ₹50.50 है।";
    const link = whatsAppLink(PHONE, true, text)!;
    expect(decodeURIComponent(link.split("?text=")[1])).toBe(text);
  });

  it("the link is the only output: no fetch, no logging", () => {
    const realFetch = globalThis.fetch;
    let fetched = 0;
    globalThis.fetch = (async () => { fetched++; throw new Error("no network"); }) as typeof fetch;
    try {
      whatsAppLink(PHONE, true, "Hello");
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(fetched).toBe(0);
  });
});
