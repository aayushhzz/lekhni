// K11 §1, §6: a customer deletion removes the phone and name, keeps the ledger totals, and a counter cannot do it.
import { describe, expect, it } from "vitest";
import { emptyLedger } from "../ledger/ledger";
import type { LedgerState, StoredEntry } from "../ledger/types";
import { addCustomer, type CustomerRecord } from "../shop/shop";
import { savePhone } from "../consent/consent";
import { AuthError } from "../auth/types";
import { setupShop, OWNER_PHONE } from "../auth/testkit";
import { guardedAppendEntry } from "../auth/writes";
import { eraseCustomer } from "./erasure";

const NOW_ISO = "2026-11-29T10:00:00+05:30";

async function fixture() {
  const s = await setupShop(Date.parse(NOW_ISO));
  let customers: CustomerRecord[] = addCustomer(s.owner.actor, [], "c1", "Ramesh Kumar");
  customers = addCustomer(s.owner.actor, customers, "c2", "Asha");
  customers = savePhone(s.owner.actor, customers, "c1", OWNER_PHONE, { given: true, at: NOW_ISO });
  let ledger: LedgerState = emptyLedger();
  const sale: StoredEntry = {
    id: "e1", shopId: s.shopId, customerId: "c1", kind: "credit_sale", amountPaise: 12000, reversesEntryId: null,
    confirmedByUser: true, billId: null, createdAt: NOW_ISO, source: "text", note: null,
  };
  ledger = guardedAppendEntry(s.owner.actor, ledger, sale);
  ledger = guardedAppendEntry(s.owner.actor, ledger, {
    ...sale, id: "e2", kind: "payment", amountPaise: -5000,
  });
  return { s, customers, ledger };
}

describe("customer erasure (K11 §1)", () => {
  it("removes the phone and name and clears consent", async () => {
    const { s, customers, ledger } = await fixture();
    const { customers: out } = eraseCustomer(s.owner.actor, customers, ledger, "c1", NOW_ISO);
    const gone = out.find((c) => c.id === "c1")!;
    expect(gone).toMatchObject({ phone: null, consent: null, deletedAt: NOW_ISO });
    expect(gone.name).not.toContain("Ramesh");
    expect(JSON.stringify(out)).not.toContain("9876543210");
    expect(JSON.stringify(out)).not.toContain("Ramesh");
  });

  it("keeps the ledger totals and does not touch the ledger", async () => {
    const { s, customers, ledger } = await fixture();
    const { balancePaise } = eraseCustomer(s.owner.actor, customers, ledger, "c1", NOW_ISO);
    expect(balancePaise).toBe(7000);
    expect(ledger.entries).toHaveLength(2);
    expect(ledger.entries.every((e) => e.customerId === "c1")).toBe(true);
  });

  it("leaves other customers as they were", async () => {
    const { s, customers, ledger } = await fixture();
    const { customers: out } = eraseCustomer(s.owner.actor, customers, ledger, "c1", NOW_ISO);
    expect(out.find((c) => c.id === "c2")).toEqual(customers.find((c) => c.id === "c2"));
  });

  it("is refused for the counter role, and nothing changes", async () => {
    const { s, customers, ledger } = await fixture();
    expect(() => eraseCustomer(s.counter.actor, customers, ledger, "c1", NOW_ISO)).toThrow(AuthError);
    expect(customers.find((c) => c.id === "c1")!.phone).toBe("+919876543210");
  });

  it("refuses a customer from another shop", async () => {
    const { s, ledger } = await fixture();
    const foreign: CustomerRecord[] = [{ id: "c9", shopId: "other", name: "Asha", phone: null, consent: null, deletedAt: null, source: "typed", aliases: [], contactRef: null, whatsappOptIn: null }];
    expect(() => eraseCustomer(s.owner.actor, foreign, ledger, "c9", NOW_ISO)).toThrow(/another shop/);
  });
});
