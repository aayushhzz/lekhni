// K11 §4: the logger refuses banned fields and any value that looks like a phone number or an amount.
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BANNED_KEY_PARTS, BANNED_KEYS_EXACT, createLogger, isBannedKey, LogRefused, type LogSink } from "./logger";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function capture(): { lines: string[]; log: ReturnType<typeof createLogger>["log"] } {
  const lines: string[] = [];
  const sink: LogSink = (l) => void lines.push(l);
  return { lines, log: createLogger(sink).log };
}

describe("logger accepts opaque fields only", () => {
  it("writes the event and an opaque shop id and counts", () => {
    const c = capture();
    c.log("sync.batch", { shopId: "shop-7f3a", sent: 3, failed: 0 });
    expect(c.lines).toEqual([`sync.batch {"shopId":"shop-7f3a","sent":3,"failed":0}`]);
  });

  it("writes an event with no fields", () => {
    const c = capture();
    c.log("app.start");
    expect(c.lines).toEqual(["app.start {}"]);
  });
});

describe("logger refuses banned fields (K11 §4)", () => {
  const examples: [string, unknown][] = [
    ["phone", "x"], ["phoneNumber", "x"], ["customer_phone", "x"], ["mobile", "x"],
    ["name", "x"], ["customerName", "x"], ["customer_name", "x"], ["shopName", "x"],
    ["transcript", "x"], ["utterance", "x"], ["text", "x"], ["audio", "x"],
    ["amount", 500], ["amountPaise", 50000], ["paise", 1], ["balance", 0], ["total", 10], ["price", 10],
  ];

  it.each(examples)("refuses field %s", (key, value) => {
    const c = capture();
    expect(() => c.log("bill.issued", { shopId: "s1", [key]: value })).toThrow(LogRefused);
    expect(c.lines).toEqual([]);
  });

  it("refuses a banned field nested inside an object or array", () => {
    const c = capture();
    expect(() => c.log("bill.issued", { shopId: "s1", bill: { lines: [{ transcript: "x" }] } })).toThrow(LogRefused);
  });

  it("refuses a phone-number value under a harmless key", () => {
    const c = capture();
    expect(() => c.log("auth.code_sent", { shopId: "s1", ref: "+919876543210" })).toThrow(LogRefused);
    expect(() => c.log("auth.code_sent", { shopId: "s1", ref: "98765 43210" })).toThrow(LogRefused);
  });

  it("refuses an amount-looking value under a harmless key", () => {
    const c = capture();
    expect(() => c.log("bill.issued", { shopId: "s1", note: "₹500 udhaar" })).toThrow(LogRefused);
    expect(() => c.log("bill.issued", { shopId: "s1", note: "Rs 120" })).toThrow(LogRefused);
    expect(() => c.log("bill.issued", { shopId: "s1", note: "500 rupaye" })).toThrow(LogRefused);
  });

  it("refuses an event name that carries a phone number or is malformed", () => {
    const c = capture();
    expect(() => c.log("9876543210")).toThrow(LogRefused);
    expect(() => c.log("Bad Event")).toThrow(LogRefused);
  });

  it("names the field in the refusal but never the value", () => {
    const c = capture();
    try {
      c.log("x.y", { customerName: "Ramesh Kumar" });
      throw new Error("expected refusal");
    } catch (e) {
      expect((e as Error).message).toContain("customerName");
      expect((e as Error).message).not.toContain("Ramesh");
    }
  });
});

describe("banned-field scan", () => {
  it("the banned lists cover phone, name, transcript and amount", () => {
    for (const k of ["phone", "name", "transcript", "amount"]) {
      const covered = isBannedKey(k) || (BANNED_KEYS_EXACT as readonly string[]).includes(k) || BANNED_KEY_PARTS.some((p) => k.includes(p));
      expect(covered).toBe(true);
    }
  });

  it("no source file outside the logger calls console directly", () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = path.join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.ts$/.test(f) && !/\.test\.ts$/.test(f) && f !== "logger.ts" && f !== "testkit.ts") {
          if (/\bconsole\.(log|info|warn|error|debug)\(/.test(readFileSync(p, "utf8"))) offenders.push(p);
        }
      }
    };
    walk(SRC);
    expect(offenders).toEqual([]);
  });
});
