// Regression tests for K04 parser fixes: decimals, Devanagari digits, strict scale multiplication,
// zero-amount refusal, balance queries ("kitna baaki"), and keyword collisions.
import { describe, expect, it } from "vitest";
import { parse } from "./parse";

describe("K04 parser regressions", () => {
  it("parses decimal quantities and decimal money up to 2 places, clarifies >2 places (K04 §3)", () => {
    expect(parse("Sharma ji ko 1.5 kilo atta, 120 rupaye, udhaar")).toMatchObject({
      intent: "sale",
      customer: "Sharma ji",
      items: [{ name: "atta", qty: 1.5, unit: "kg" }],
      amountPaise: 12000,
      credit: true,
    });
    expect(parse("do kilo atta, 12.50 rupaye")).toMatchObject({
      intent: "sale",
      items: [{ name: "atta", qty: 2, unit: "kg" }],
      amountPaise: 1250,
    });
    expect(parse("do kilo atta, 12.505 rupaye")).toMatchObject({
      intent: "clarify",
      reason: "ambiguous_amount",
    });
  });

  it("converts Devanagari digits (K04 §2 rule 1)", () => {
    expect(parse("रमेश ने ५०० रुपये दिए")).toMatchObject({
      intent: "payment",
      customer: "रमेश",
      amountPaise: 50000,
    });
  });

  it("refuses digit + non-scale word ('2 pachas') and zero-rupee payments", () => {
    expect(parse("Ramesh ne 2 pachas rupaye diye")).toMatchObject({
      intent: "clarify",
      reason: "ambiguous_amount",
    });
    expect(parse("Ramesh ne 0 rupaye diye")).toMatchObject({
      intent: "clarify",
      reason: "ambiguous_amount",
    });
    expect(parse("Ramesh ne 2 sau rupaye diye")).toMatchObject({
      intent: "payment",
      customer: "Ramesh",
      amountPaise: 20000,
    });
  });

  it("routes 'kitna baaki' to query_balance and does not let bare 'sab' hijack sales", () => {
    expect(parse("Sharma ji ka kitna baaki hai")).toEqual({
      intent: "query_balance",
      customer: "Sharma ji",
    });
    expect(parse("Priya ko 2 kilo sab 120 rupaye udhaar")).toMatchObject({
      intent: "sale",
      customer: "Priya",
      amountPaise: 12000,
      credit: true,
    });
    expect(parse("Sharma ji ko 2 kg cheeni 90 rupaye cash")).toMatchObject({
      intent: "sale",
      customer: "Sharma ji",
      items: [{ name: "cheeni", qty: 2, unit: "kg" }],
      amountPaise: 9000,
      credit: false,
    });
  });
});
