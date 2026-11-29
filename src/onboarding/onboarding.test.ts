import { describe, expect, it } from "vitest";
import { newProfile, setShopDetails, setTaxStatus, addItem, gstinProblem, type ShopProfile } from "../shop/shop";
import { setupShop } from "../auth/testkit";
import {
  applicableSteps, canSkip, skipStep, itemFormFields, missingSteps, stepDone, TAX_OPTIONS, ITEM_TARGET,
  DEFAULT_TAX_STATUS, type OnboardingInput,
} from "./onboarding";

const GSTIN = "27AAPFU0939F1ZV"; // format only: state 27, 15 characters

function input(profile: ShopProfile, itemCount = 0, firstSaleDone = false): OnboardingInput {
  return { profile, itemCount, firstSaleDone };
}

describe("skip rules (K10 §2)", () => {
  it("the shop name and the tax status cannot be skipped; every other step can", () => {
    expect(canSkip("name_town")).toBe(false);
    expect(canSkip("tax_status")).toBe(false);
    for (const s of ["gstin_state", "bill_prefix", "upi", "items", "first_sale"] as const) expect(canSkip(s)).toBe(true);
    expect(() => skipStep([], "tax_status")).toThrow(/cannot be skipped/);
    expect(() => skipStep([], "name_town")).toThrow(/cannot be skipped/);
    expect(skipStep(["items"], "items")).toEqual(["items"]);
  });

  it("a skipped item table still shows as missing on the home screen", () => {
    const p = { ...newProfile("s1"), name: "Sharma", taxStatus: "unregistered" as const };
    const skipped = skipStep([], "items");
    expect(skipped).toEqual(["items"]);
    const text = missingSteps(input(p, 3)).map((m) => m.text);
    expect(text).toContain("Item table adhoora hai");
  });

  it("GSTIN is asked only for registered shops; an unregistered shop never sees it", () => {
    expect(applicableSteps("unregistered")).not.toContain("gstin_state");
    expect(applicableSteps("regular")).toContain("gstin_state");
    expect(applicableSteps("composition")).toContain("gstin_state");
  });

  it("optional steps never appear as missing (UPI, prefix)", () => {
    const p = { ...newProfile("s1"), name: "Sharma", taxStatus: "unregistered" as const };
    const ids = missingSteps(input(p, 0, false)).map((m) => m.step);
    expect(ids).not.toContain("upi");
    expect(ids).not.toContain("bill_prefix");
  });

  it("the item step is done at 10 items; first sale is done when recorded", () => {
    const p = { ...newProfile("s1"), name: "Sharma", taxStatus: "unregistered" as const };
    expect(stepDone("items", input(p, ITEM_TARGET - 1))).toBe(false);
    expect(stepDone("items", input(p, ITEM_TARGET))).toBe(true);
    expect(stepDone("first_sale", input(p, 0, true))).toBe(true);
  });
});

describe("tax status question (K10 §2 step 3)", () => {
  it("has one plain explanation per option and defaults to not registered", () => {
    expect(TAX_OPTIONS.map((o) => o.value)).toEqual(["unregistered", "composition", "regular"]);
    for (const o of TAX_OPTIONS) expect(o.explanation.length).toBeGreaterThan(20);
    expect(DEFAULT_TAX_STATUS).toBe("unregistered");
  });

  it("the default is pre-selected but not saved until the owner answers", async () => {
    const s = await setupShop(Date.parse("2026-11-29T10:00:00+05:30"));
    const p = newProfile(s.shopId);
    expect(p.taxStatus).toBeNull();                         // the question is open
    expect(setTaxStatus(s.owner.actor, p, DEFAULT_TAX_STATUS).taxStatus).toBe("unregistered");
  });

  it("a registered shop must give a valid GSTIN and a state; an unregistered shop clears both", async () => {
    const s = await setupShop(Date.parse("2026-11-29T10:00:00+05:30"));
    const p = newProfile(s.shopId);
    expect(() => setTaxStatus(s.owner.actor, p, "regular", { stateName: "Maharashtra" })).toThrow(/GSTIN/);
    expect(() => setTaxStatus(s.owner.actor, p, "regular", { gstin: GSTIN })).toThrow(/state is required/);
    const reg = setTaxStatus(s.owner.actor, p, "regular", { gstin: GSTIN.toLowerCase(), stateName: "Maharashtra" });
    expect(reg).toMatchObject({ taxStatus: "regular", gstin: GSTIN, stateName: "Maharashtra" });
    const back = setTaxStatus(s.owner.actor, reg, "unregistered");
    expect(back).toMatchObject({ gstin: null, stateName: null });
  });

  it("GSTIN format: 15 characters, state code 01–38, rejected otherwise", () => {
    expect(gstinProblem(GSTIN)).toBeNull();
    expect(gstinProblem("27AAPFU0939F1Z")).not.toBeNull();   // 14 characters
    expect(gstinProblem("99AAPFU0939F1ZV")).toMatch(/state code/);
    expect(gstinProblem("27AAPFU0939F1AV")).not.toBeNull();  // missing the Z
  });
});

describe("shop name and prefix (K10 §2 steps 2, 5)", () => {
  it("the name is required; the prefix defaults to KB and must be letters and digits", async () => {
    const s = await setupShop(Date.parse("2026-11-29T10:00:00+05:30"));
    const p = newProfile(s.shopId);
    expect(p.prefix).toBe("KB");
    expect(() => setShopDetails(s.owner.actor, p, { name: "   " })).toThrow(/name is required/);
    expect(() => setShopDetails(s.owner.actor, p, { name: "Sharma", prefix: "1KB" })).toThrow(/bill prefix/);
    expect(setShopDetails(s.owner.actor, p, { name: "Sharma", town: " Pune " })).toMatchObject({ name: "Sharma", town: "Pune", prefix: "KB" });
  });
});

describe("item table step (K10 §2 step 7)", () => {
  it("tax rate and HSN are asked only for regular shops; other shops get a note instead", () => {
    expect(itemFormFields("regular")).toEqual({ taxRate: true, hsn: true, note: null });
    const other = itemFormFields("unregistered");
    expect(other.taxRate).toBe(false);
    expect(other.hsn).toBe(false);
    expect(other.note).toMatch(/regular GST/);
  });

  it("a regular shop item with no rate stays null (tax not set), and a non-regular shop refuses a rate", async () => {
    const s = await setupShop(Date.parse("2026-11-29T10:00:00+05:30"));
    const reg = addItem(s.owner.actor, [], "regular", { name: "atta", unit: "kg" });
    expect(reg[0].taxRatePercent).toBeNull();
    expect(() => addItem(s.owner.actor, [], "unregistered", { name: "atta", unit: "kg", taxRatePercent: 5 })).toThrow(/only for regular/);
    expect(() => addItem(s.owner.actor, [], "unregistered", { name: "atta", unit: "kg", hsn: "1101" })).toThrow(/only for regular/);
  });

  it("names are unique (case-insensitive), units must be known, prices whole paise", async () => {
    const s = await setupShop(Date.parse("2026-11-29T10:00:00+05:30"));
    const one = addItem(s.owner.actor, [], "unregistered", { name: "Atta", unit: "kg", pricePaise: 4000 });
    expect(() => addItem(s.owner.actor, one, "unregistered", { name: "atta", unit: "kg" })).toThrow(/already exists/);
    expect(() => addItem(s.owner.actor, [], "unregistered", { name: "dal", unit: "bori" })).toThrow(/unknown unit/);
    expect(() => addItem(s.owner.actor, [], "unregistered", { name: "dal", unit: "kg", pricePaise: 40.5 })).toThrow(/whole paise/);
  });
});

describe("home screen nudges (K10 §2)", () => {
  it("a shop with nothing done lists the item table, the first sale and the GSTIN if registered", () => {
    const p = { ...newProfile("s1"), name: "Sharma", taxStatus: "regular" as const, gstin: null, stateName: null };
    const text = missingSteps(input(p)).map((m) => m.text);
    expect(text).toEqual(["GSTIN aur state bharna baaki hai", "Item table adhoora hai", "Pehli bikri abhi baaki hai"]);
  });
});
