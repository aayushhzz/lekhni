// K08 §3, K14 §1. The haptic tick is skipped silently where vibration is missing or fails.
import { describe, expect, it } from "vitest";
import { hapticTick } from "./feedback";

describe("hapticTick", () => {
  it("vibrates for 25 ms when the device supports it", () => {
    const calls: number[] = [];
    expect(hapticTick({ vibrate: (ms) => { calls.push(ms); return true; } })).toBe(true);
    expect(calls).toEqual([25]);
  });

  it("does nothing on a device without vibration", () => {
    expect(hapticTick({})).toBe(false);
    expect(hapticTick(undefined)).toBe(false);
  });

  it("never throws when the device refuses to vibrate", () => {
    expect(hapticTick({ vibrate: () => { throw new Error("blocked"); } })).toBe(false);
  });
});
