import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  shouldCaptureIdleKey,
  WISPR_SETTLE_MS,
  WisprDetector,
  type WisprTriggerReason,
} from "./wispr";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-29T10:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("WisprDetector", () => {
  it("detects bulk paste (insertFromPaste) and auto-submits after 350ms settle debounce", () => {
    const submitted: string[] = [];
    const reasons: WisprTriggerReason[] = [];
    const detector = new WisprDetector({
      onAutoSubmit: (text) => submitted.push(text),
      onDetect: (reason) => reasons.push(reason),
    });

    const detected = detector.handleInput({
      value: "Sharma ji ko 2 kg atta 120 rupaye udhaar",
      inputType: "insertFromPaste",
      data: null,
    });

    expect(detected).toBe(true);
    expect(detector.pending).toBe(true);
    expect(reasons).toEqual(["paste"]);

    vi.advanceTimersByTime(WISPR_SETTLE_MS - 1);
    expect(submitted).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(submitted).toEqual(["Sharma ji ko 2 kg atta 120 rupaye udhaar"]);
    expect(detector.pending).toBe(false);
  });

  it("detects insertReplacementText even for short or shorter replacements", () => {
    const submitted: string[] = [];
    const detector = new WisprDetector({
      onAutoSubmit: (text) => submitted.push(text),
    });

    // Short replacement
    expect(
      detector.handleInput({
        value: "Haan",
        inputType: "insertReplacementText",
        data: "Haan",
      }),
    ).toBe(true);
    vi.advanceTimersByTime(350);
    expect(submitted).toEqual(["Haan"]);

    // Replacement that is shorter than previous draft
    detector.sync("Ramesh ko 2 kilo aata");
    expect(
      detector.handleInput({
        value: "No",
        inputType: "insertReplacementText",
        data: "No",
      }),
    ).toBe(true);
    vi.advanceTimersByTime(350);
    expect(submitted).toEqual(["Haan", "No"]);
  });

  it("detects single-event character delta >= 4 while ignoring delta <= 3", () => {
    const submitted: string[] = [];
    const detector = new WisprDetector({
      onAutoSubmit: (text) => submitted.push(text),
    });

    // 3 chars in one event is below bulk delta threshold
    expect(detector.handleInput({ value: "ram", inputType: "insertText" })).toBe(false);
    vi.advanceTimersByTime(500);
    expect(submitted).toEqual([]);

    // Adding 4+ chars in a single event triggers bulk-delta
    expect(detector.handleInput({ value: "ramesh ko 2 kg", inputType: "insertText" })).toBe(true);
    vi.advanceTimersByTime(349);
    expect(submitted).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(submitted).toEqual(["ramesh ko 2 kg"]);
  });

  it("detects rapid keystroke burst (>= 6 chars within 120ms) and settles after 350ms", () => {
    const submitted: string[] = [];
    const detector = new WisprDetector({
      onAutoSubmit: (text) => submitted.push(text),
    });

    const word = "Ramesh"; // 6 chars
    let acc = "";
    for (let i = 0; i < 5; i += 1) {
      acc += word[i];
      expect(detector.handleInput({ value: acc, inputType: "insertText", data: word[i] })).toBe(false);
      vi.advanceTimersByTime(15); // total elapsed before 6th char = 75ms < 120ms
    }

    // 6th char inside 120ms triggers rapid-burst
    acc += word[5];
    expect(detector.handleInput({ value: acc, inputType: "insertText", data: word[5] })).toBe(true);

    vi.advanceTimersByTime(349);
    expect(submitted).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(submitted).toEqual(["Ramesh"]);
  });

  it("resets the 350ms settle debounce when user continues dictating before settle", () => {
    const submitted: string[] = [];
    const detector = new WisprDetector({
      onAutoSubmit: (text) => submitted.push(text),
    });

    detector.handleInput({ value: "Ramesh ko", inputType: "insertFromPaste" });
    vi.advanceTimersByTime(200);
    expect(submitted).toEqual([]);

    // Second dictation chunk arrives at t=200ms -> resets 350ms timer to t=550ms
    expect(
      detector.handleInput({
        value: "Ramesh ko 2 kg atta 120 rupaye",
        inputType: "insertFromPaste",
      }),
    ).toBe(true);

    vi.advanceTimersByTime(200); // t=400ms (past original 350ms!)
    expect(submitted).toEqual([]);

    vi.advanceTimersByTime(150); // t=550ms (200 + 350)
    expect(submitted).toEqual(["Ramesh ko 2 kg atta 120 rupaye"]);
  });

  it("cancels pending auto-submit when user deletes, manually edits, or calls cancel()", () => {
    const submitted: string[] = [];
    const detector = new WisprDetector({
      onAutoSubmit: (text) => submitted.push(text),
    });

    // Backspace cancels pending paste
    detector.handleInput({ value: "Ramesh ko 200", inputType: "insertFromPaste" });
    vi.advanceTimersByTime(150);
    expect(detector.handleInput({ value: "Ramesh ko 20", inputType: "deleteContentBackward" })).toBe(false);
    expect(detector.pending).toBe(false);
    vi.advanceTimersByTime(500);
    expect(submitted).toEqual([]);

    // Manual 1-char edit after a paste cancels pending auto-submit (and does not false-trigger burst)
    detector.sync("");
    detector.handleInput({ value: "Ramesh ko", inputType: "insertFromPaste" });
    vi.advanceTimersByTime(50);
    expect(detector.handleInput({ value: "Ramesh ko ", inputType: "insertText", data: " " })).toBe(false);
    expect(detector.pending).toBe(false);
    vi.advanceTimersByTime(500);
    expect(submitted).toEqual([]);

    // Explicit cancel()
    detector.sync("");
    detector.handleInput({ value: "500 rupaye mile", inputType: "insertFromPaste" });
    expect(detector.pending).toBe(true);
    detector.cancel();
    expect(detector.pending).toBe(false);
    vi.advanceTimersByTime(500);
    expect(submitted).toEqual([]);
  });

  it("leaves normal 1-char human typing completely untouched", () => {
    const submitted: string[] = [];
    const detector = new WisprDetector({
      onAutoSubmit: (text) => submitted.push(text),
    });

    const sentence = "Ramesh ko 2 kg atta 120 rupaye udhaar";
    let typed = "";
    for (const ch of sentence) {
      typed += ch;
      expect(detector.handleInput({ value: typed, inputType: "insertText", data: ch })).toBe(false);
      vi.advanceTimersByTime(85); // natural human cadence (~11.7 chars/sec, ~2 chars per 120ms)
    }

    vi.advanceTimersByTime(1000);
    expect(submitted).toEqual([]);

    // Also safe when pre-filled draft is followed by single-char typing
    detector.sync("Ramesh ne ");
    expect(detector.handleInput({ value: "Ramesh ne 5", inputType: "insertText", data: "5" })).toBe(false);
    vi.advanceTimersByTime(500);
    expect(submitted).toEqual([]);
  });

  it("ignores dictation when disabled and cancels pending submit on disable", () => {
    const submitted: string[] = [];
    const detector = new WisprDetector({
      enabled: false,
      onAutoSubmit: (text) => submitted.push(text),
    });

    expect(detector.handleInput({ value: "Ramesh ko 500", inputType: "insertFromPaste" })).toBe(false);
    vi.advanceTimersByTime(500);
    expect(submitted).toEqual([]);

    // Enable -> schedules -> disable mid-debounce cancels immediately
    detector.setEnabled(true);
    detector.sync("");
    expect(detector.handleInput({ value: "Ramesh ko 500", inputType: "insertFromPaste" })).toBe(true);
    expect(detector.pending).toBe(true);
    vi.advanceTimersByTime(200);
    detector.enabled = false;
    expect(detector.pending).toBe(false);
    vi.advanceTimersByTime(500);
    expect(submitted).toEqual([]);
  });

  it("ignores whitespace-only bulk pastes", () => {
    const submitted: string[] = [];
    const detector = new WisprDetector({
      onAutoSubmit: (text) => submitted.push(text),
    });

    expect(detector.handleInput({ value: "    \n  ", inputType: "insertFromPaste" })).toBe(false);
    vi.advanceTimersByTime(500);
    expect(submitted).toEqual([]);
  });
});

describe("shouldCaptureIdleKey", () => {
  it("captures printable keys and paste when focused outside forms", () => {
    const body = { tagName: "BODY" } as unknown as EventTarget;
    const div = { tagName: "DIV" } as unknown as EventTarget;

    expect(shouldCaptureIdleKey(null, "r", false)).toBe(true);
    expect(shouldCaptureIdleKey(body, "R", false)).toBe(true);
    expect(shouldCaptureIdleKey(div, "5", false)).toBe(true);
    expect(shouldCaptureIdleKey(body, "र", false)).toBe(true);
    expect(shouldCaptureIdleKey(body, "₹", false)).toBe(true);
    expect(shouldCaptureIdleKey(body, "v", true)).toBe(true);
    expect(shouldCaptureIdleKey(body, "V", true)).toBe(true);
    expect(shouldCaptureIdleKey(body, "Paste", false)).toBe(true);
  });

  it("never steals focus from input, textarea, select, or contentEditable elements", () => {
    const input = { tagName: "INPUT" } as unknown as EventTarget;
    const textarea = { tagName: "textarea" } as unknown as EventTarget;
    const select = { tagName: "SELECT" } as unknown as EventTarget;
    const editableProp = { tagName: "DIV", isContentEditable: true } as unknown as EventTarget;
    const editableAttr = {
      tagName: "DIV",
      getAttribute: (name: string) => (name === "contenteditable" ? "true" : null),
    } as unknown as EventTarget;
    const nestedInEditable = {
      tagName: "SPAN",
      parentElement: { tagName: "DIV", contentEditable: "plaintext-only" },
    } as unknown as EventTarget;
    const nestedInInput = {
      tagName: "SPAN",
      closest: (sel: string) => (sel.includes("input") ? input : null),
    } as unknown as EventTarget;

    for (const target of [input, textarea, select, editableProp, editableAttr, nestedInEditable, nestedInInput]) {
      expect(shouldCaptureIdleKey(target, "a", false)).toBe(false);
      expect(shouldCaptureIdleKey(target, "v", true)).toBe(false);
    }
  });

  it("rejects non-printable navigation keys, whitespace-only keys, and non-paste modifier shortcuts", () => {
    const body = { tagName: "BODY" } as unknown as EventTarget;

    for (const key of ["Enter", "Escape", "Tab", "Backspace", "ArrowDown", "Shift", "Meta", "F5", "", " "]) {
      expect(shouldCaptureIdleKey(body, key, false)).toBe(false);
    }

    for (const shortcutKey of ["c", "a", "r", "x", "z", "f", "k"]) {
      expect(shouldCaptureIdleKey(body, shortcutKey, true)).toBe(false);
    }
  });
});
