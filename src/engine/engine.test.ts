// Unit tests for K05: customer resolution (C1–C5), read-back formatting, reply keys and forbidden words.
import { describe, expect, it } from "vitest";
import { formatINR } from "../domain/money";
import { matchCustomers, solvePrice } from "./resolve";
import { REPLIES, t, type ReplyKey } from "./replies";
import { readBackText } from "./readback";
import type { Customer, Lang } from "./types";
import { checkTurn } from "./safety";
import { handle, newSession } from "./engine";
import type { Ctx, Shop, Item, Session } from "./types";

const LANGS: Lang[] = ["hi", "hinglish", "en"];
const FORBIDDEN = /\b(submitted|filed|approved|guaranteed|loan)\b/i;

const customers: Customer[] = [
  { id: "c-ramesh", name: "Ramesh Sharma", phoneLast4: "1234", lastVisit: "2026-11-20" },
  { id: "c-suresh", name: "Suresh Sharma", phoneLast4: "5678", lastVisit: "2026-11-01" },
  { id: "c-priya", name: "Priya", phoneLast4: null, lastVisit: null },
];

const items: Item[] = [{ name: "atta", aliases: ["aata"], unit: "kg", taxRatePercent: null, defaultPaise: null }];
const shop: Shop = { id: "shop-1", prefix: "LKH" };

function ctxFactory(start: string) {
  let n = 0;
  let ms = Date.parse(start);
  return {
    at(iso: string): Ctx {
      ms = Date.parse(iso);
      return { now: iso, nowMs: ms, newId: () => `id-${++n}` };
    },
  };
}

describe("C1–C3 customer resolution", () => {
  it("honorifics are ignored: 'Priya ji' matches 'Priya'", () => {
    expect(matchCustomers(customers, "Priya ji").map((c) => c.id)).toEqual(["c-priya"]);
  });
  it("C3: two matches are returned together, never merged", () => {
    expect(matchCustomers(customers, "Sharma ji").map((c) => c.id).sort()).toEqual(["c-ramesh", "c-suresh"]);
  });
  it("an exact name beats a partial match", () => {
    const withSharma = [...customers, { id: "c-sharma", name: "Sharma", phoneLast4: null, lastVisit: null }];
    expect(matchCustomers(withSharma, "Sharma").map((c) => c.id)).toEqual(["c-sharma"]);
  });
  it("no match is an empty list (C4/C5 decide what to ask)", () => {
    expect(matchCustomers(customers, "Naveen")).toEqual([]);
  });
});

describe("C1 cash sale and C5 new name for a cash sale", () => {
  it("C1: a sale with no customer is a cash sale, saved with no customer", () => {
    const c = ctxFactory("2026-11-29T10:00:00+05:30");
    let s = newSession(shop, customers, items);
    s = handle(s, "do kilo atta, dedh sau", c.at("2026-11-29T10:00:00+05:30")).session;
    const turn = handle(s, "haan", c.at("2026-11-29T10:00:05+05:30"));
    expect(turn.outcome).toBe("saved");
    expect(turn.session.ledger.entries[0].customerId).toBeNull();
    expect(turn.session.ledger.entries[0].kind).toBe("cash_sale");
  });
  it("C5: a new name on a cash sale is asked about, and 'nahi' saves a cash sale with no name", () => {
    const c = ctxFactory("2026-11-29T10:00:00+05:30");
    const s = newSession(shop, customers, items);
    const asked = handle(s, "Naveen ko do kilo atta, dedh sau, cash", c.at("2026-11-29T10:00:00+05:30"));
    expect(asked.session.pending?.kind).toBe("new_customer");
    const cash = handle(asked.session, "nahi", c.at("2026-11-29T10:00:03+05:30"));
    expect(cash.session.pending?.kind).toBe("confirm");
    expect(cash.session.customers).toHaveLength(customers.length);
  });
});

describe("C2 one match is used and read back with the balance", () => {
  it("a single match ('Priya ji') is read back by name with the balance, and no new customer is made", () => {
    const c = ctxFactory("2026-11-29T10:00:00+05:30");
    const s = newSession(shop, customers, items);
    const turn = handle(s, "Priya ji ko ek kilo atta, 50 rupaye, udhaar", c.at("2026-11-29T10:00:00+05:30"));
    expect(turn.outcome).toBe("readback");
    expect(turn.reply).toContain("Priya");
    expect(turn.session.pending?.kind).toBe("confirm");
    expect(turn.session.customers).toHaveLength(customers.length);
    expect(checkTurn(s, turn)).toEqual([]);
  });
});

describe("C4 new name on credit opens a khata only after a yes", () => {
  it("asks with the name as typed, creates nothing before yes, and 'nahi' leaves no customer and no entry", () => {
    const c = ctxFactory("2026-11-29T10:00:00+05:30");
    const s = newSession(shop, customers, items);
    const asked = handle(s, "Naveen ko ek kilo atta, 50 rupaye, udhaar", c.at("2026-11-29T10:00:00+05:30"));
    expect(asked.outcome).toBe("asked");
    expect(asked.reply).toContain("Naveen");
    expect(asked.session.pending?.kind).toBe("new_customer");
    expect(asked.session.customers).toHaveLength(customers.length);
    expect(checkTurn(s, asked)).toEqual([]);

    const no = handle(asked.session, "nahi", c.at("2026-11-29T10:00:03+05:30"));
    expect(no.session.customers).toHaveLength(customers.length);
    expect(no.session.ledger.entries).toHaveLength(0);
    expect(checkTurn(asked.session, no)).toEqual([]);
  });
});

describe("C3 ambiguous customer never gets an entry", () => {
  it("asks with two details to tell them apart, and saves nothing", () => {
    const c = ctxFactory("2026-11-29T10:00:00+05:30");
    const s = newSession(shop, customers, items);
    const turn = handle(s, "Sharma ji ko do kilo atta, 120 rupaye, udhaar", c.at("2026-11-29T10:00:00+05:30"));
    expect(turn.outcome).toBe("ambiguous");
    expect(turn.reply).toContain("1234");
    expect(turn.reply).toContain("2026-11-20");
    expect(checkTurn(s, turn)).toEqual([]);
    expect(turn.session.ledger.entries).toHaveLength(0);
  });
  it("the answer picks one customer, then read-back shows that customer", () => {
    const c = ctxFactory("2026-11-29T10:00:00+05:30");
    let s = newSession(shop, customers, items);
    s = handle(s, "Sharma ji ko do kilo atta, 120 rupaye, udhaar", c.at("2026-11-29T10:00:00+05:30")).session;
    const turn = handle(s, "Ramesh", c.at("2026-11-29T10:00:05+05:30"));
    expect(turn.outcome).toBe("readback");
    expect(turn.reply).toContain("Ramesh Sharma");
  });
});

describe("read-back formatter", () => {
  const line = { itemName: "atta", qty: 2, unit: "kg", qtyBase: 2000, perUnitBase: 1000, unitPricePaise: 6000,
    taxRatePercent: 5, taxablePaise: 12000, taxPaise: 600, linePaise: 12600 };
  const writeFor = (totalPaise: number, low: boolean, credit = true) => ({
    kind: "sale" as const, customerId: "c-priya", customerName: "Priya", credit, lines: [{ ...line, linePaise: totalPaise }],
    totalPaise, replaces: null, low,
  });

  it("groups lakhs in the Indian way", () => {
    expect(readBackText("hinglish", writeFor(12500000, false), 0, false)).toContain("₹1,25,000");
  });
  it("a low-confidence command adds 'Pakka?'", () => {
    expect(readBackText("hinglish", writeFor(12000, true), 0, true)).toContain("Pakka?");
  });
  it("a high-confidence command does not", () => {
    expect(readBackText("hinglish", writeFor(12000, true), 0, false)).not.toContain("Pakka?");
  });
  it("the total read back is the total saved (same number, formatted)", () => {
    expect(readBackText("en", writeFor(12600, false, false), null, false)).toContain(formatINR(12600));
  });
});

describe("rate solving (no guessed prices)", () => {
  it("finds the whole-paise rate when one exists", () => {
    expect(solvePrice(12000, 2000, 1000, null)).toBe(6000);
  });
  it("returns null when no whole-paise rate gives the total", () => {
    expect(solvePrice(25000, 3000, 1000, null)).toBeNull();
  });
});

describe("replies (K05 §6)", () => {
  it("every key exists in every language", () => {
    const keys = Object.keys(REPLIES.en) as ReplyKey[];
    for (const lang of LANGS) {
      for (const k of keys) expect(REPLIES[lang][k], `${lang}.${k}`).toEqual(expect.any(String));
      expect(Object.keys(REPLIES[lang]).sort()).toEqual([...keys].sort());
    }
  });
  it("no reply uses a forbidden word", () => {
    for (const lang of LANGS) {
      for (const [k, v] of Object.entries(REPLIES[lang])) expect(v, `${lang}.${k}`).not.toMatch(FORBIDDEN);
    }
  });
  it("fills placeholders", () => {
    expect(t("en", "ask_qty", { item: "atta" })).toBe("How much atta?");
  });
});

describe("a turn that leaves a question open is re-timed (S5 clock)", () => {
  it("a session with no pending question is untouched by an unknown utterance", () => {
    const c = ctxFactory("2026-11-29T10:00:00+05:30");
    const s: Session = newSession(shop, customers, items);
    const turn = handle(s, "kuch bhi", c.at("2026-11-29T10:00:00+05:30"));
    expect(turn.intent).toBe("unknown");
    expect(checkTurn(s, turn)).toEqual([]);
  });

  it("preserves customer, amount, and credit across clarify_missing_item", () => {
    const c = ctxFactory("2026-11-29T10:00:00+05:30");
    const ramesh: Customer = { id: "c-ramesh", name: "Ramesh Yadav", phoneLast4: null, lastVisit: null };
    const s = newSession(shop, [ramesh], items, "hinglish");
    const t1 = handle(s, "Ramesh ko 250 rupaye udhaar", c.at("2026-11-29T10:00:00+05:30"));
    expect(t1.outcome).toBe("asked");
    expect(t1.session.pending?.kind).toBe("ask_item");
    const t2 = handle(t1.session, "5 kg atta", c.at("2026-11-29T10:01:00+05:30"));
    expect(t2.outcome).toBe("readback");
    expect(t2.readbackTotalPaise).toBe(25000);
    expect(t2.reply).toContain("Ramesh Yadav");
    expect(t2.reply).toContain("udhaar");
  });

  it("an unknown item asks to add it; a tap on a shop item picks that item instead, and nothing is added", () => {
    const c = ctxFactory("2026-11-29T10:00:00+05:30");
    const ramesh: Customer = { id: "c-ramesh", name: "Ramesh Yadav", phoneLast4: null, lastVisit: null };
    const s = newSession(shop, [ramesh], items, "hinglish");
    const asked = handle(s, "Ramesh ko 2 kg kaju 500 rupaye udhaar", c.at("2026-11-29T10:00:00+05:30"));
    expect(asked.session.pending?.kind).toBe("new_item");
    const picked = handle(asked.session, "atta", c.at("2026-11-29T10:01:00+05:30"));
    expect(picked.outcome).toBe("readback");
    expect(picked.session.pending?.kind).toBe("confirm");
    expect(picked.session.items).toEqual(items);
    expect(picked.session.ledger.entries.length).toBe(0);
  });
});
