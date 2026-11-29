// K05 §4. Approval gate: natural approval phrases save a pending write; anything with a new amount, customer or item does not.
import { describe, expect, it } from "vitest";
import { handle, newSession } from "./engine";
import { isApproval } from "./approval";
import type { Item, Shop } from "./types";
import { ctxAt } from "../ui/state";

const shop: Shop = { id: "shop-approval", prefix: "INV", taxStatus: "unregistered" };
const atta: Item = { name: "atta", aliases: [], unit: "kg", taxRatePercent: null, defaultPaise: 4500 };

let n = 0;
const ctx = (ms: number) => ctxAt(Date.UTC(2026, 10, 29, 4, 30) + ms, () => `id-${n++}`);

/** A session with one cash sale waiting for yes (2 kg atta, ₹90). */
function waitingForYes() {
  const start = newSession(shop, [], [atta], "hinglish");
  const asked = handle(start, "2 kg atta", ctx(1));
  expect(asked.outcome).toBe("readback");
  expect(asked.session.pending?.kind).toBe("confirm");
  return asked.session;
}

const PHRASES = [
  "haan", "haa", "ji", "ok", "okay", "theek hai", "thik hai", "sahi hai", "yes", "done",
  "likh do", "likh dijiye", "kar do", "kar dijiye", "bana do", "bana dijiye", "save karo", "save kar do",
  "de do", "de dijiye", "haan likh do", "ji kar do", "ok save karo", "haan ji", "dedo", "pakka",
  "हाँ", "जी", "ठीक है", "लिख दो",
];

describe("isApproval recognises natural approval phrases", () => {
  it.each(PHRASES)("%s", (phrase) => {
    expect(isApproval(phrase)).toBe(true);
  });
});

describe("isApproval refuses anything carrying a new amount, customer or item", () => {
  it.each([
    "haan 200 rupaye",
    "haan likh do 200",
    "2 kg atta likh do",
    "haan likh do Sharma ko",
    "ok ramesh",
    "do",          // the number 2, not an approval
    "haan do",     // "do" is not a helper after "haan"
    "likh",        // a verb with no helper
    "nahi",        // a negative is not an approval (the parser handles it)
    "cancel",
    "haan nahi",
    "",
  ])("%s", (text) => {
    expect(isApproval(text)).toBe(false);
  });
});

describe("the gate in the engine", () => {
  it.each(PHRASES)("saves the pending sale on %s", (phrase) => {
    const turn = handle(waitingForYes(), phrase, ctx(2));
    expect(turn.outcome).toBe("saved");
    expect(turn.session.ledger.entries).toHaveLength(1);
    expect(turn.session.ledger.entries[0].amountPaise).toBe(9000);
  });

  it("does not save on an accidental approval with a new amount", () => {
    for (const text of ["haan 200 rupaye", "haan likh do 200", "2 kg atta likh do"]) {
      const turn = handle(waitingForYes(), text, ctx(2));
      expect(turn.outcome, text).not.toBe("saved");
      expect(turn.session.ledger.entries, text).toHaveLength(0);
    }
  });

  it("keeps negatives working: nahi and cancel discard the pending sale", () => {
    for (const text of ["nahi", "cancel"]) {
      const turn = handle(waitingForYes(), text, ctx(2));
      expect(turn.outcome, text).toBe("cancelled");
      expect(turn.session.pending, text).toBeNull();
      expect(turn.session.ledger.entries, text).toHaveLength(0);
    }
  });
});
