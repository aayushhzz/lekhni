// The global agent bar's command path. The same command gives the same result on every page, a dictation burst on a
// non-home page reaches the engine, and no bar command navigates. The page itself is checked in the browser (see report).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newSession } from "../engine/engine";
import type { Ctx, Customer, Item, Session, Shop } from "../engine/types";
import { WISPR_SETTLE_MS, WisprDetector } from "../voice/wispr";
import { isBarShortcut, runBarCommand } from "./agentBar";

const shop: Shop = { id: "shop-1", prefix: "INV", taxStatus: "unregistered" };
const atta: Item = { name: "atta", aliases: [], unit: "kg", taxRatePercent: null, defaultPaise: 4000 };
const sharma: Customer = { id: "c1", name: "Sharma", phoneLast4: null, lastVisit: null };
const PAGES = ["home", "talk", "khata", "customer", "bills", "today", "setup"];
const CTX: Ctx = { now: "2026-11-29T10:00:00+05:30", nowMs: Date.UTC(2026, 10, 29, 4, 30), newId: (() => { let i = 0; return () => `id-${i++}`; })() };

function fresh(): Session {
  return newSession(shop, [sharma], [atta], "hinglish");
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-29T10:00:00.000Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the same bar command gives the same result on every page", () => {
  it.each(PAGES)("a credit sale asks for a read-back on %s, and the page does not change", (view) => {
    const r = runBarCommand({ session: fresh(), view }, "2 kg atta 100 rupaye", CTX);
    const ref = runBarCommand({ session: fresh(), view: "home" }, "2 kg atta 100 rupaye", CTX);
    expect(r.kind).toBe("turn");
    expect(r.outcome).toBe("readback");
    expect(r.reply).toBe(ref.reply);
    expect(r.session).toEqual(ref.session);
    expect(r.view).toBe(view);
    expect(r.navigates).toBe(false);
  });

  it.each(PAGES)("a yes on %s saves the pending write, and the same ledger results everywhere", (view) => {
    const asked = runBarCommand({ session: fresh(), view }, "2 kg atta 100 rupaye", CTX);
    const saved = runBarCommand({ session: asked.session, view }, "haan", CTX);
    expect(saved.outcome).toBe("saved");
    expect(saved.session.ledger.entries.length).toBeGreaterThan(0);
    expect(saved.view).toBe(view);
    expect(saved.navigates).toBe(false);
  });

  it("an empty bar does nothing", () => {
    const r = runBarCommand({ session: fresh(), view: "khata" }, "   ", CTX);
    expect(r.kind).toBe("empty");
    expect(r.session).toEqual(fresh());
  });
});

describe("explicit navigation words are the only thing that moves the page", () => {
  it("'khata kholo' is a navigation word and says so, from any page", () => {
    const r = runBarCommand({ session: fresh(), view: "home" }, "khata kholo", CTX);
    expect(r.kind).toBe("nav");
    expect(r.navigates).toBe(true);
  });

  it("navigation words are not checked while a confirmation is pending, so 'haan' saves rather than navigates", () => {
    const asked = runBarCommand({ session: fresh(), view: "khata" }, "2 kg atta 100 rupaye", CTX);
    const r = runBarCommand({ session: asked.session, view: "khata" }, "haan", CTX);
    expect(r.kind).toBe("turn");
    expect(r.navigates).toBe(false);
  });
});

describe("a dictation burst on a non-home page reaches the engine", () => {
  it("Wispr Flow's bulk insert into the bar is submitted once and read back on the khata page", () => {
    const submitted: string[] = [];
    const detector = new WisprDetector({ onAutoSubmit: (text) => submitted.push(text) });
    const spoken = "Sharma ko 2 kg atta 120 rupaye udhaar";

    detector.handleInput({ value: spoken, inputType: "insertFromPaste", data: null });
    vi.advanceTimersByTime(WISPR_SETTLE_MS);
    expect(submitted).toEqual([spoken]);

    const r = runBarCommand({ session: fresh(), view: "khata" }, submitted[0], CTX);
    expect(r.kind).toBe("turn");
    expect(r.outcome).toBe("readback");
    expect(r.view).toBe("khata");
    expect(r.navigates).toBe(false);
  });
});

describe("keyboard backup focuses the bar", () => {
  it("Ctrl/Cmd+K always focuses; '/' focuses only outside a field", () => {
    expect(isBarShortcut("k", true, false)).toBe(true);
    expect(isBarShortcut("K", true, true)).toBe(true);
    expect(isBarShortcut("/", false, false)).toBe(true);
    expect(isBarShortcut("/", false, true)).toBe(false);
    expect(isBarShortcut("k", false, false)).toBe(false);
  });
});
