import { describe, expect, it } from "vitest";
import { PRESET_SEEDS } from "../config/presetSeeds";
import { BUSINESS_PRESETS } from "../ui/presets";
import { DEFAULT_BUSINESS_TYPE, PRESET_CHOICES, starterItemsFor } from "./presetChoice";

describe("onboarding preset choice (K27 §3)", () => {
  it("offers trader, service and retail in that order, with a title and a subtitle each", () => {
    expect(PRESET_CHOICES.map((p) => p.id)).toEqual(["trader", "service", "retail"]);
    for (const p of PRESET_CHOICES) {
      expect(p.title.length).toBeGreaterThan(0);
      expect(p.subtitle.length).toBeGreaterThan(0);
    }
    expect(DEFAULT_BUSINESS_TYPE).toBe("trader");
  });

  it("starter items are the chosen preset's table, copied so the preset is never shared or changed", () => {
    for (const p of PRESET_CHOICES) {
      const items = starterItemsFor(p.id);
      expect(items).toEqual(BUSINESS_PRESETS[p.id].items);
      expect(items.length).toBeGreaterThan(0);
    }
    const copy = starterItemsFor("trader");
    copy[0].aliases.push("changed");
    expect(BUSINESS_PRESETS.trader.items[0].aliases).not.toContain("changed");
  });

  it("every starter item name is unique within its preset", () => {
    for (const p of PRESET_CHOICES) {
      const names = starterItemsFor(p.id).map((it) => it.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it("starter prices stay whole paise and every preset item traces to the flagged seed table", () => {
    for (const p of PRESET_CHOICES) {
      expect(BUSINESS_PRESETS[p.id].items).toEqual(PRESET_SEEDS.items[p.id]);
      for (const it of starterItemsFor(p.id)) {
        expect(it.defaultPaise === null || Number.isInteger(it.defaultPaise)).toBe(true);
      }
    }
  });
});
