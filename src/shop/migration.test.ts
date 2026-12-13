// K16 §2, K09 §4: a customer saved before K16 migrates to the new record without losing anything.
import { describe, expect, it } from "vitest";
import { migrateCustomer } from "./shop";

describe("customer records saved before K16 (K16 §2)", () => {
  it("fills source, aliases, contactRef and opt-in with defaults and keeps every old field", () => {
    const old = {
      id: "c-1", shopId: "shop-1", name: "Sharma", phone: null, consent: null, deletedAt: null,
    };
    expect(migrateCustomer(old)).toEqual({
      ...old, source: "typed", aliases: [], contactRef: null, whatsappOptIn: null,
    });
  });

  it("keeps the phone and consent of an old consented customer exactly as they were", () => {
    const consent = { at: "2026-11-20T09:00:00+05:30", recordedBy: "m-1" };
    const old = { id: "c-2", shopId: "shop-1", name: "Priya", phone: "+919876500030", consent, deletedAt: null };
    const m = migrateCustomer(old);
    expect(m.phone).toBe("+919876500030");
    expect(m.consent).toEqual(consent);
    expect(m.source).toBe("typed");
  });

  it("does not overwrite fields that a K16 record already has", () => {
    const k16 = {
      id: "c-3", shopId: "shop-1", name: "Sunita", phone: null, consent: null, deletedAt: null,
      source: "contact_pick" as const, aliases: ["Sunita ji"], contactRef: "picker-9", whatsappOptIn: null,
    };
    expect(migrateCustomer(k16)).toEqual(k16);
  });
});
