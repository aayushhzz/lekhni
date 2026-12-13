// K10 §1, §5: role checks for each write type. A counter user cannot change tax or setup, delete a customer,
// or cancel a bill older than a day. Every guarded write checks the role on the server side (here, in writes.ts).
import { describe, expect, it } from "vitest";
import { emptyLedger } from "../ledger/ledger";
import type { BillLine, LedgerState, StoredEntry } from "../ledger/types";
import { addCustomer, addItem, deleteCustomer, setShopDetails, setTaxStatus, newProfile, type CustomerRecord } from "../shop/shop";
import { savePhone } from "../consent/consent";
import { authorize, COUNTER_CANCEL_WINDOW_MS, type WriteAction } from "./roles";
import { guardedAppendEntry, guardedCancelBill, guardedIssueBill, guardedReverseEntry, actorFor } from "./writes";
import { AuthError } from "./types";
import { setupShop, OWNER_PHONE } from "./testkit";
import { resolveSession } from "./auth";

const NOW = Date.parse("2026-11-29T10:00:00+05:30");
const NOW_ISO = "2026-11-29T10:00:00+05:30";
const BILL_ISO = "2026-11-28T11:00:00+05:30";   // 23 h before NOW
const OLD_BILL_ISO = "2026-11-28T09:00:00+05:30"; // 25 h before NOW

const line = (): BillLine => ({
  itemName: "atta", qty: 1, unit: "kg", qtyBase: 1000, perUnitBase: 1000, unitPricePaise: 4000,
  taxRatePercent: null, taxablePaise: 4000, taxPaise: 0, linePaise: 4000,
});

const expectForbidden = (fn: () => unknown) => {
  try { fn(); } catch (e) { expect(e).toBeInstanceOf(AuthError); expect((e as AuthError).code).toBe("forbidden"); return; }
  throw new Error("expected forbidden");
};

describe("role table (K10 §1)", () => {
  const counterOK: WriteAction[] = ["customer.write", "sale.record", "payment.record", "reversal.record", "bill.issue"];
  const ownerOnly: WriteAction[] = ["shop.setup", "shop.tax_status", "item.write", "member.manage", "customer.delete"];

  it.each(counterOK)("counter may %s", (a) => {
    expect(() => authorize("counter", a)).not.toThrow();
  });

  it.each(ownerOnly)("counter may not %s", (a) => {
    expectForbidden(() => authorize("counter", a));
  });

  it("owner may do everything", () => {
    for (const a of [...counterOK, ...ownerOnly, "bill.cancel" as const]) {
      expect(() => authorize("owner", a)).not.toThrow();
    }
  });

  it("counter cancels a bill only within a day", () => {
    expect(() => authorize("counter", "bill.cancel", COUNTER_CANCEL_WINDOW_MS)).not.toThrow();
    expectForbidden(() => authorize("counter", "bill.cancel", COUNTER_CANCEL_WINDOW_MS + 1));
    expectForbidden(() => authorize("counter", "bill.cancel"));
  });
});

describe("guarded money writes", () => {
  it("counter can add a payment and an opening balance is owner-or-counter per the table", async () => {
    const s = await setupShop(NOW);
    const e: StoredEntry = {
      id: "e1", shopId: s.shopId, customerId: "c1", kind: "payment", amountPaise: -5000, reversesEntryId: null,
      confirmedByUser: true, billId: null, createdAt: NOW_ISO, source: "text", note: null,
    };
    const out = guardedAppendEntry(s.counter.actor, emptyLedger(), e);
    expect(out.entries).toHaveLength(1);
  });

  it("counter may record an opening balance (the table gives it customer.write)", async () => {
    const s = await setupShop(NOW);
    const e: StoredEntry = {
      id: "e2", shopId: s.shopId, customerId: "c1", kind: "opening_balance", amountPaise: 1000, reversesEntryId: null,
      confirmedByUser: true, billId: null, createdAt: NOW_ISO, source: "text", note: null,
    };
    expect(() => guardedAppendEntry(s.counter.actor, emptyLedger(), e)).not.toThrow();
  });

  it("counter issues a bill; the bill is recorded against the actor's shop", async () => {
    const s = await setupShop(NOW);
    const out = guardedIssueBill(s.counter.actor, emptyLedger(), {
      shopId: s.shopId, billId: "b1", entryId: "be1", prefix: "KB", fy: "2026-27", kind: "cash",
      customerId: null, lines: [line()], totalPaise: 4000, createdAt: NOW_ISO, confirmedByUser: true,
    });
    expect(out.bills[0].number).toBe("KB/2026-27/0001");
  });

  it("counter cancels a bill from 23 hours ago, but not one from 25 hours ago; the owner can cancel both", async () => {
    const s = await setupShop(NOW);
    const issue = (billId: string, createdAt: string, fy = "2026-27") => guardedIssueBill(s.owner.actor, emptyLedger(), {
      shopId: s.shopId, billId, entryId: `${billId}-e`, prefix: "KB", fy, kind: "cash",
      customerId: null, lines: [line()], totalPaise: 4000, createdAt, confirmedByUser: true,
    });
    const recent = issue("recent", BILL_ISO);
    const cancelled = guardedCancelBill(s.counter.actor, recent, { billId: "recent", reversalId: "r1", reason: "galat", createdAt: NOW_ISO, confirmedByUser: true }, NOW);
    expect(cancelled.bills[0].status).toBe("cancelled");

    const old = issue("old", OLD_BILL_ISO);
    expectForbidden(() => guardedCancelBill(s.counter.actor, old, { billId: "old", reversalId: "r2", reason: "galat", createdAt: NOW_ISO, confirmedByUser: true }, NOW));
    const ownerCancelled = guardedCancelBill(s.owner.actor, old, { billId: "old", reversalId: "r2", reason: "galat", createdAt: NOW_ISO, confirmedByUser: true }, NOW);
    expect(ownerCancelled.bills[0].status).toBe("cancelled");
  });

  it("counter reverses a plain payment", async () => {
    const s = await setupShop(NOW);
    const pay: StoredEntry = {
      id: "p1", shopId: s.shopId, customerId: "c1", kind: "payment", amountPaise: -5000, reversesEntryId: null,
      confirmedByUser: true, billId: null, createdAt: NOW_ISO, source: "text", note: null,
    };
    const withPay = guardedAppendEntry(s.counter.actor, emptyLedger(), pay);
    const undone = guardedReverseEntry(s.counter.actor, withPay, { reversalId: "rv1", entryId: "p1", createdAt: NOW_ISO, confirmedByUser: true });
    expect(undone.entries).toHaveLength(2);
  });

  it("a write for another shop is refused even when the role allows it", async () => {
    const s = await setupShop(NOW);
    const e: StoredEntry = {
      id: "x1", shopId: "some-other-shop", customerId: "c1", kind: "payment", amountPaise: -5000, reversesEntryId: null,
      confirmedByUser: true, billId: null, createdAt: NOW_ISO, source: "text", note: null,
    };
    expect(() => guardedAppendEntry(s.owner.actor, emptyLedger(), e)).toThrow(/another shop/);
  });

  it("an expired session cannot reach a write at all", async () => {
    const s = await setupShop(NOW);
    const later = NOW + 31 * 24 * 60 * 60 * 1000;
    expect(() => actorFor(s.state, s.counter.token, later)).toThrow(/session expired/);
    expect(() => resolveSession(s.state, s.owner.token, later)).toThrow(AuthError);
  });
});

describe("guarded setup and customer writes", () => {
  const profile = (shopId: string) => newProfile(shopId);

  it("counter cannot change tax status, setup, or the item table; owner can", async () => {
    const s = await setupShop(NOW);
    const p = profile(s.shopId);
    expectForbidden(() => setTaxStatus(s.counter.actor, p, "unregistered"));
    expectForbidden(() => setShopDetails(s.counter.actor, p, { name: "Sharma Kirana" }));
    expectForbidden(() => addItem(s.counter.actor, [], null, { name: "atta", unit: "kg" }));
    expect(setShopDetails(s.owner.actor, p, { name: "Sharma Kirana" }).name).toBe("Sharma Kirana");
    expect(setTaxStatus(s.owner.actor, p, "unregistered").taxStatus).toBe("unregistered");
    expect(addItem(s.owner.actor, [], null, { name: "atta", unit: "kg" })).toHaveLength(1);
  });

  it("counter cannot delete a customer; the owner can, and the phone and name are erased", async () => {
    const s = await setupShop(NOW);
    const customers: CustomerRecord[] = addCustomer(s.counter.actor, [], "c1", "Ramesh");
    expectForbidden(() => deleteCustomer(s.counter.actor, customers, "c1", NOW_ISO));
    const withPhone = savePhone(s.counter.actor, customers, "c1", OWNER_PHONE, { given: true, at: NOW_ISO });
    const gone = deleteCustomer(s.owner.actor, withPhone, "c1", NOW_ISO);
    expect(gone[0]).toMatchObject({ phone: null, consent: null, deletedAt: NOW_ISO });
    expect(gone[0].name).not.toBe("Ramesh");
  });

  it("counter can add a customer by name", async () => {
    const s = await setupShop(NOW);
    expect(addCustomer(s.counter.actor, [], "c1", "Ramesh")).toHaveLength(1);
  });

  it("a write on another shop's customer is refused", async () => {
    const s = await setupShop(NOW);
    const foreign: CustomerRecord[] = [{ id: "c9", shopId: "other", name: "Asha", phone: null, consent: null, deletedAt: null, source: "typed", aliases: [], contactRef: null, whatsappOptIn: null }];
    expect(() => deleteCustomer(s.owner.actor, foreign, "c9", NOW_ISO)).toThrow(/another shop/);
  });
});
