// K18 §7.8 and §12. The mic never stays open in a hidden page. Wiring check over the app source:
// the visibility listener must reach the session machine (page_hidden) and close an open mic.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const src = readFileSync(join(__dirname, "app.ts"), "utf8");

describe("hidden page ends the voice session (K18 §7.8)", () => {
  it("listens for visibilitychange and checks document.hidden", () => {
    expect(src).toMatch(/addEventListener\("visibilitychange"/);
    expect(src).toMatch(/if \(!document\.hidden\) return;/);
  });

  it("dispatches page_hidden to the session machine", () => {
    expect(src).toMatch(/voiceDispatch\(\{ type: "page_hidden" \}\)/);
  });

  it("closes an open mic when the page is hidden", () => {
    const block = src.slice(src.indexOf('addEventListener("visibilitychange"'));
    const end = block.indexOf("\n});");
    expect(block.slice(0, end)).toMatch(/if \(micRun\) endMic\("idle"\);/);
  });
});
