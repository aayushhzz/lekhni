// K19 §6, §7. First-open delivery: due once per IST day after 05:00, the lastBriefingDate record, and no other writes.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Shop } from "../engine/types";
import { briefingDue, istDayAndHour, markBriefingShown } from "./delivery";
import { buildBriefing } from "./briefing";

// Instants are written as IST wall-clock times and converted to epoch ms, so the test reads like the shop's day.
const ist = (wall: string) => Date.parse(`${wall}+05:30`);
const SHOP: Shop = { id: "s1", prefix: "KB", taxStatus: "unregistered" };

describe("K19 §6 briefingDue", () => {
  it("is not due before 05:00 IST and due at 05:00 IST", () => {
    expect(briefingDue(SHOP, ist("2026-12-13T04:59:59"))).toBe(false);
    expect(briefingDue(SHOP, ist("2026-12-13T05:00:00"))).toBe(true);
  });

  it("uses IST days: 00:30 IST with a UTC date of the day before is still the new IST day", () => {
    // 2026-12-13T00:30 IST is 2026-12-12T19:00Z; the IST day is 13 Dec, hour 0, so not due yet.
    expect(istDayAndHour(ist("2026-12-13T00:30:00"))).toEqual({ day: "2026-12-13", hour: 0 });
    expect(briefingDue(SHOP, ist("2026-12-13T00:30:00"))).toBe(false);
  });

  it("is due once per date: reopening after the record shows nothing new", () => {
    const shown = markBriefingShown(SHOP, ist("2026-12-13T09:00:00"));
    expect(shown.lastBriefingDate).toBe("2026-12-13");
    expect(briefingDue(shown, ist("2026-12-13T09:05:00"))).toBe(false);
    expect(briefingDue(shown, ist("2026-12-13T18:00:00"))).toBe(false);
  });

  it("is due again on the next IST day", () => {
    const shown = markBriefingShown(SHOP, ist("2026-12-13T09:00:00"));
    expect(briefingDue(shown, ist("2026-12-14T05:00:00"))).toBe(true);
    expect(briefingDue(shown, ist("2026-12-14T04:30:00"))).toBe(false);
  });

  it("does not change the shop it is given", () => {
    const before = JSON.stringify(SHOP);
    markBriefingShown(SHOP, ist("2026-12-13T09:00:00"));
    expect(JSON.stringify(SHOP)).toBe(before);
  });

  it("is deterministic and has no clock or network call in the module", () => {
    const src = readFileSync(new URL("./delivery.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/Date\.now|fetch\(/);
    const a = markBriefingShown(SHOP, ist("2026-12-13T09:00:00"));
    const b = markBriefingShown(SHOP, ist("2026-12-13T09:00:00"));
    expect(a).toEqual(b);
  });
});

describe("K19 §6 reads change no state", () => {
  it("building the briefing leaves the ledger and customers as they were", () => {
    const state = { entries: [], bills: [] };
    const customers = [{ id: "c1", name: "Sharma ji", phoneLast4: null, lastVisit: null }];
    const before = JSON.stringify({ state, customers });
    buildBriefing(state, customers, [], "2026-12-13T09:00:00+05:30", "Asia/Kolkata");
    expect(JSON.stringify({ state, customers })).toBe(before);
  });
});
