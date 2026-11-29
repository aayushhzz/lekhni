import { describe, expect, it } from "vitest";
import { IDLE_CLOSE_MS, ListenController, PAUSE_MS, SPEECH_RMS } from "./listenController";

const LOUD = SPEECH_RMS * 3;
const QUIET = 0;

describe("ListenController (K06 §8)", () => {
  it("cuts a segment after 5 s of pause following speech", () => {
    const c = new ListenController(0);
    expect(c.level(LOUD, 100)).toBeNull();
    expect(c.tick(100 + PAUSE_MS - 1)).toBeNull();
    expect(c.tick(100 + PAUSE_MS)).toEqual({ kind: "segment" });
    // One segment per pause: no repeat until speech comes back.
    expect(c.tick(100 + PAUSE_MS + 1000)).toBeNull();
  });

  it("does not cut a segment during silence before any speech", () => {
    const c = new ListenController(0);
    expect(c.level(QUIET, 10_000)).toBeNull();
    expect(c.tick(PAUSE_MS * 2)).toBeNull();
  });

  it("closes after 60 s with no text", () => {
    const c = new ListenController(0);
    expect(c.tick(IDLE_CLOSE_MS - 1)).toBeNull();
    expect(c.tick(IDLE_CLOSE_MS)).toEqual({ kind: "close", reason: "idle" });
  });

  it("text resets the 60 s idle timer", () => {
    const c = new ListenController(0);
    c.text(50_000);
    expect(c.tick(IDLE_CLOSE_MS)).toBeNull();
    expect(c.tick(50_000 + IDLE_CLOSE_MS)).toEqual({ kind: "close", reason: "idle" });
  });

  it("a press sends heard speech, then closes", () => {
    const c = new ListenController(0);
    c.level(LOUD, 1000);
    expect(c.press()).toEqual([{ kind: "segment" }, { kind: "close", reason: "user" }]);
  });

  it("a press with no speech only closes", () => {
    const c = new ListenController(0);
    expect(c.press()).toEqual([{ kind: "close", reason: "user" }]);
  });
});
