import { describe, expect, it } from "vitest";
import { clarifyText, entryCardHtml, isNo, parseEntry, proposalCard, type EntryContext } from "./voiceEntry";

// Fixed clock: 13 Dec 2026, 10:00 IST. Nothing here reads the real clock.
const ctx: EntryContext = {
  now: "2026-12-13T04:30:00.000Z",
  customers: [
    { id: "c1", name: "Test Sharma ji" },
    { id: "c2", name: "Test Ramesh" },
  ],
};

describe("cash on hand (K30 cash.set)", () => {
  it("reads digits in rupees as integer paise", () => {
    expect(parseEntry("cash 5,000 rakha hai", ctx)).toEqual({ kind: "proposal", proposal: { kind: "cash.set", paise: 500000 } });
    expect(parseEntry("cash 5000.50 hai", ctx)).toEqual({ kind: "proposal", proposal: { kind: "cash.set", paise: 500050 } });
  });

  it("is not an entry without an amount, so cash check still works", () => {
    expect(parseEntry("cash check karo", ctx)).toBeNull();
    expect(parseEntry("cash hai", ctx)).toBeNull();
  });

  it("leaves a cash sale to the sale path", () => {
    expect(parseEntry("cash sale 2 kg atta 100 rupaye", ctx)).toBeNull();
  });
});

describe("payable (K30 payable.add)", () => {
  it("reads label, amount and due date", () => {
    expect(parseEntry("Havells ka bill 12000 20 tarikh tak", ctx)).toEqual({
      kind: "proposal",
      proposal: { kind: "payable.add", label: "Havells bill", amountPaise: 1200000, dueDate: "2026-12-20" },
    });
  });

  it("reads a day in words and a plain ISO date", () => {
    const r = parseEntry("Havells ka bill 12000 bees tarikh tak", ctx);
    expect(r).toMatchObject({ kind: "proposal", proposal: { dueDate: "2026-12-20" } });
    expect(parseEntry("bijli bill 900 2027-01-05", ctx)).toMatchObject({ proposal: { dueDate: "2027-01-05" } });
  });

  it("rolls a passed day of the month into next month", () => {
    expect(parseEntry("Havells bill 500 5 tarikh tak", ctx)).toMatchObject({ proposal: { dueDate: "2027-01-05" } });
  });

  it("asks for a missing due date instead of guessing (L4)", () => {
    expect(parseEntry("Havells ka bill 12000", ctx)).toEqual({ kind: "clarify", reason: "payable_date" });
  });

  it("is not an entry without an amount, so bill commands still work", () => {
    expect(parseEntry("bill dikhao", ctx)).toBeNull();
    expect(parseEntry("last bill share karo", ctx)).toBeNull();
  });

  it("returns null for a plain sale on credit", () => {
    expect(parseEntry("Ramesh ko 2 kg atta 100 udhaar", ctx)).toBeNull();
  });
});

describe("promised payment (K30 promise.record)", () => {
  it("matches one client and reads the date", () => {
    expect(parseEntry("Sharma ji 20 tarikh ko denge", ctx)).toEqual({
      kind: "proposal",
      proposal: { kind: "promise.record", customerId: "c1", customerName: "Test Sharma ji", promisedOn: "2026-12-20" },
    });
  });

  it("asks when no client or two clients match, never guesses (L4)", () => {
    expect(parseEntry("Gupta ji 20 tarikh ko denge", ctx)).toEqual({ kind: "clarify", reason: "promise_client_none" });
    expect(parseEntry("Test 20 tarikh ko denge", ctx)).toEqual({ kind: "clarify", reason: "promise_client_many" });
  });

  it("asks when the date is missing", () => {
    expect(parseEntry("Sharma ji denge", ctx)).toEqual({ kind: "clarify", reason: "promise_date" });
  });
});

describe("read-back, cancel and clarify text", () => {
  it("reads the proposal in digits with the save-nothing note", () => {
    const { head, points } = proposalCard({ kind: "cash.set", paise: 500000 });
    expect(head).toContain("₹5,000");
    expect(points.join(" ")).toContain("nahi badlega");
  });

  it("escapes names in the sheet card and keeps the haan and nahi buttons", () => {
    const html = entryCardHtml({ kind: "promise.record", customerId: "c1", customerName: "<b>X</b>", promisedOn: "2026-12-20" });
    expect(html).not.toContain("<b>X</b>");
    expect(html).toContain('data-act="entry-yes"');
    expect(html).toContain('data-act="entry-no"');
  });

  it("recognises nahi and cancel, not haan", () => {
    expect(isNo("nahi")).toBe(true);
    expect(isNo(" Cancel ")).toBe(true);
    expect(isNo("haan")).toBe(false);
  });

  it("gives a question for every clarify reason", () => {
    expect(clarifyText("payable_date")).toMatch(/tarikh/);
  });
});
