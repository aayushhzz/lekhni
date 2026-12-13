import { describe, expect, it } from "vitest";
import { buildMessage, MESSAGE_KINDS, MESSAGE_LANGS, type MessageContext } from "./messages";

const full: MessageContext = {
  shopName: "Sharma Kirana",
  customerName: "Ramesh",
  billNumber: "KB/2026-27/0001",
  totalPaise: 15050,
  amountPaise: 10000,
  balancePaise: 5050,
  upiLink: "upi://pay?pa=shop%40upi&am=150.50",
  statementLines: ["1 Dec  Atta 2 kg  ₹120.00", "2 Dec  Payment  ₹100.00"],
};

describe("message kinds (K15 §1.3)", () => {
  it("every kind × every language exists and produces text", () => {
    for (const kind of MESSAGE_KINDS) {
      for (const lang of MESSAGE_LANGS) {
        expect(buildMessage(kind, full, lang).length).toBeGreaterThan(10);
      }
    }
  });

  it("amounts come from paise through formatINR (rupees, two decimals)", () => {
    expect(buildMessage("bill", full, "en")).toContain("₹150.50");
    expect(buildMessage("reminder", full, "en")).toContain("₹50.50");
  });

  it("the bill names the shop, the bill number and the total in every language", () => {
    for (const lang of MESSAGE_LANGS) {
      const t = buildMessage("bill", full, lang);
      expect(t).toContain("Sharma Kirana");
      expect(t).toContain("KB/2026-27/0001");
      expect(t).toContain("₹150.50");
    }
  });

  it("adds the UPI line only when a UPI link is given", () => {
    expect(buildMessage("bill", full, "en")).toContain(full.upiLink!);
    expect(buildMessage("bill", { ...full, upiLink: null }, "en")).not.toContain("upi://");
  });

  it("the statement uses the last 10 lines only", () => {
    const many = Array.from({ length: 12 }, (_, i) => `line-${i}`);
    const t = buildMessage("statement", { ...full, statementLines: many }, "en");
    expect(t).not.toContain("line-1\n");
    expect(t).toContain("line-2");
    expect(t).toContain("line-11");
  });

  it("refuses to build a message when a needed value is missing", () => {
    expect(() => buildMessage("bill", { shopName: "X" }, "en")).toThrow(RangeError);
    expect(() => buildMessage("reminder", { shopName: "X" }, "hi")).toThrow(RangeError);
  });
});

describe("forbidden words and claims (CLAUDE.md rule 9, K07 §2)", () => {
  const forbidden = /submitted|filed|approved|guaranteed|GST invoice/i;
  it("no template in any kind or language uses a forbidden word", () => {
    for (const kind of MESSAGE_KINDS) {
      for (const lang of MESSAGE_LANGS) {
        expect(buildMessage(kind, full, lang)).not.toMatch(forbidden);
      }
    }
  });
});

describe("reminder tone (K15 §1.3)", () => {
  const threat = /last date|due date|deadline|warning|legal|police|penalty|late fee|by tomorrow|aaj tak|kal tak|जुर्माना|अंतिम तिथि|कल तक|आज तक/i;
  it("a reminder never carries a deadline or threat phrase", () => {
    for (const lang of MESSAGE_LANGS) {
      expect(buildMessage("reminder", full, lang)).not.toMatch(threat);
    }
  });
});
