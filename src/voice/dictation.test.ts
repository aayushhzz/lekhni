// K14 §3. Dictation into the composer stops speech; our own programmatic writes do not.
import { describe, expect, it } from "vitest";
import { dictationStopHandler, isDictationEvent } from "./dictation";

describe("isDictationEvent", () => {
  it.each(["beforeinput", "input", "compositionstart"])("the shopkeeper's %s in the composer stops speech", (type) => {
    expect(isDictationEvent({ type, isTrusted: true, targetId: "typebox" })).toBe(true);
  });

  it("our own programmatic write (untrusted event) does not stop speech", () => {
    expect(isDictationEvent({ type: "input", isTrusted: false, targetId: "typebox" })).toBe(false);
    expect(isDictationEvent({ type: "beforeinput", isTrusted: false, targetId: "typebox" })).toBe(false);
  });

  it("typing elsewhere (search box, shop name) does not stop speech", () => {
    expect(isDictationEvent({ type: "input", isTrusted: true, targetId: "search" })).toBe(false);
    expect(isDictationEvent({ type: "input", isTrusted: true, targetId: null })).toBe(false);
  });

  it("other events in the composer (keydown, focus) do not stop speech", () => {
    expect(isDictationEvent({ type: "keydown", isTrusted: true, targetId: "typebox" })).toBe(false);
  });
});

describe("dictationStopHandler", () => {
  const fake = (type: string, isTrusted: boolean, id: string | null) =>
    ({ type, isTrusted, target: id === null ? null : { id } }) as unknown as Event;

  it("calls stop for trusted dictation into the composer, and only then", () => {
    let stops = 0;
    const handle = dictationStopHandler(() => { stops++; });
    handle(fake("beforeinput", true, "typebox"));
    handle(fake("input", true, "typebox"));
    handle(fake("compositionstart", true, "typebox"));
    handle(fake("input", false, "typebox")); // our own write
    handle(fake("input", true, "search"));
    expect(stops).toBe(3);
  });
});
