// K26 §1–§2. The stage rules: orb phase, ghost-chip cap, and the browse strip.
import { describe, expect, it } from "vitest";
import { activeBrowseTab, BROWSE_TABS, ghostChipCount, MAX_GHOST_CHIPS, orbPhase } from "./stage";
import { LABELS } from "./labels";

const IDLE = { listening: false, speaking: false, ttsLoading: false, aiThinking: false, errorText: "" };

describe("orb phase (K26 §1, from the K24 session phase)", () => {
  it("is off when the session is off", () => {
    expect(orbPhase("off")).toBe("off");
  });

  it("listens while the mic is opening or open", () => {
    expect(orbPhase("starting")).toBe("listening");
    expect(orbPhase("listening")).toBe("listening");
    expect(orbPhase("hearing")).toBe("listening");
  });

  it("understands from the segment until the reply starts or the turn ends", () => {
    expect(orbPhase("understanding")).toBe("understanding");
    expect(orbPhase("asking")).toBe("understanding");
    expect(orbPhase("acting")).toBe("understanding");
  });

  it("speaks while a reply plays", () => {
    expect(orbPhase("speaking")).toBe("speaking");
  });

  it("shows the recovery state on error", () => {
    expect(orbPhase("error")).toBe("error");
  });
});

describe("ghost chips (K26 §1)", () => {
  it("shows at most three", () => {
    expect(ghostChipCount(9, false)).toBe(MAX_GHOST_CHIPS);
    expect(MAX_GHOST_CHIPS).toBe(3);
  });

  it("shows none while a read-back or a voice turn is running", () => {
    expect(ghostChipCount(3, true)).toBe(0);
  });

  it("never goes negative", () => {
    expect(ghostChipCount(-2, false)).toBe(0);
  });
});

describe("browse strip (K26 §1)", () => {
  it("has Khata, Bills and Today in that order", () => {
    expect([...BROWSE_TABS]).toEqual(["khata", "bills", "today"]);
  });

  it("marks a customer as Khata and a bill as Bills", () => {
    expect(activeBrowseTab("customer")).toBe("khata");
    expect(activeBrowseTab("bill")).toBe("bills");
    expect(activeBrowseTab("today")).toBe("today");
  });

  it("marks no tab on Home or Setup", () => {
    expect(activeBrowseTab("home")).toBeNull();
    expect(activeBrowseTab("setup")).toBeNull();
  });

  it("its labels exist in all three languages", () => {
    for (const k of ["btn_khata", "btn_bill", "btn_today"] as const) {
      expect(Object.keys(LABELS[k]).sort(), k).toEqual(["en", "hi", "hinglish"]);
    }
  });
});
