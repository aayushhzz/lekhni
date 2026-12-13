import { describe, expect, it } from "vitest";
import { addCustomer, type CustomerRecord } from "../shop/shop";
import { setupShop, OWNER_PHONE, COUNTER_PHONE } from "../auth/testkit";
import { savePhone } from "./consent";
import { AuthError } from "../auth/types";

const NOW = Date.parse("2026-11-29T10:00:00+05:30");
const NOW_ISO = "2026-11-29T10:00:00+05:30";

async function withCustomer() {
  const s = await setupShop(NOW);
  const customers = addCustomer(s.owner.actor, [], "c1", "Ramesh");
  return { s, customers };
}

describe("consent before a phone number is saved (K10 §4, K11 §3)", () => {
  it("refuses to save a phone without consent, and leaves the customer unchanged", async () => {
    const { s, customers } = await withCustomer();
    expect(() => savePhone(s.owner.actor, customers, "c1", OWNER_PHONE, null)).toThrow(/consent is needed/);
    expect(() => savePhone(s.owner.actor, customers, "c1", OWNER_PHONE, { given: false, at: NOW_ISO })).toThrow(AuthError);
    expect(customers[0].phone).toBeNull();
  });

  it("saves the phone with the consent time and who recorded it, once consent is given", async () => {
    const { s, customers } = await withCustomer();
    const out = savePhone(s.counter.actor, customers, "c1", OWNER_PHONE, { given: true, at: NOW_ISO });
    expect(out[0].phone).toBe("+919876543210");
    expect(out[0].consent).toEqual({ at: NOW_ISO, recordedBy: s.counter.actor.memberId });
  });

  it("refuses a consent time that is not a date", async () => {
    const { s, customers } = await withCustomer();
    expect(() => savePhone(s.owner.actor, customers, "c1", OWNER_PHONE, { given: true, at: "not a date" })).toThrow(/not a valid date/);
  });

  it("a different number needs its own consent; the same number with consent on record needs none", async () => {
    const { s, customers } = await withCustomer();
    const saved = savePhone(s.owner.actor, customers, "c1", OWNER_PHONE, { given: true, at: NOW_ISO });
    expect(savePhone(s.owner.actor, saved, "c1", OWNER_PHONE, null)).toBe(saved);
    expect(() => savePhone(s.owner.actor, saved, "c1", COUNTER_PHONE, null)).toThrow(/consent is needed/);
  });

  it("refuses an invalid phone even with consent", async () => {
    const { s, customers } = await withCustomer();
    expect(() => savePhone(s.owner.actor, customers, "c1", "12345", { given: true, at: NOW_ISO })).toThrow(/valid Indian mobile/);
  });

  it("refuses a phone for another shop's customer, and for a deleted customer", async () => {
    const { s, customers } = await withCustomer();
    const foreign: CustomerRecord[] = [{ id: "c9", shopId: "other", name: "Asha", phone: null, consent: null, deletedAt: null, source: "typed", aliases: [], contactRef: null, whatsappOptIn: null }];
    expect(() => savePhone(s.owner.actor, foreign, "c9", OWNER_PHONE, { given: true, at: NOW_ISO })).toThrow(/another shop/);
    const deleted: CustomerRecord[] = [{ ...customers[0], deletedAt: NOW_ISO }];
    expect(() => savePhone(s.owner.actor, deleted, "c1", OWNER_PHONE, { given: true, at: NOW_ISO })).toThrow(/was deleted/);
  });
});
