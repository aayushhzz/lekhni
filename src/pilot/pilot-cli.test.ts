import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterAll, describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const CLI = path.join(ROOT, "scripts/pilot.mjs");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lekhni-pilot-test-"));
const log = path.join(dir, "pilot-log.jsonl");
const exportFile = path.join(dir, "fake-export.json");

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const run = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args, "--log", log], { cwd: ROOT, encoding: "utf8" });

// Fake export, not real shop data: 10 opaque shop codes, 7 of them daily users in week 4.
function writeFakeExport() {
  const day = (i: number) => new Date(Date.parse("2026-12-07") + i * 86_400_000).toISOString().slice(0, 10);
  const shops = Array.from({ length: 10 }, (_, s) => {
    const shopCode = `S${String(s + 1).padStart(2, "0")}`;
    const days = s < 7 ? [21, 22, 23, 24, 25] : [21];
    const entries = days.flatMap((d, di) =>
      Array.from({ length: s < 7 ? 5 : 1 }, (_, i) => ({
        id: `${shopCode}-${di}-${i}`,
        customerId: null,
        kind: "cash_sale",
        amountPaise: 4000,
        createdAt: `${day(d)}T04:30:00.000Z`,
        source: "voice",
        reversesEntryId: null,
        confirmedByUser: true,
      })),
    );
    return { shopCode, entries };
  });
  fs.writeFileSync(exportFile, JSON.stringify({ format: "lekhni-pilot-export", version: 1, pilotStart: "2026-12-07", shops }));
}

describe("pilot CLI", () => {
  writeFakeExport();

  it("logs a support request and a sale test with opaque codes", () => {
    expect(run("log", "support", "--shop", "S01", "--week", "1", "--area", "voice", "--question", "do kilo galat suna").status).toBe(0);
    expect(
      run("log", "sale-test", "--shop", "S01", "--week", "1", "--mode", "voice", "--seconds", "12.5", "--parser-correct", "yes", "--readback-changed", "no").status,
    ).toBe(0);
    expect(run("check").status).toBe(0);
  });

  it("refuses a shop given by name, a phone number in free text, and a rupee amount with paise beyond two digits", () => {
    expect(run("log", "support", "--shop", "Sharma", "--week", "1", "--area", "voice", "--question", "x").status).toBe(1);
    expect(run("log", "support", "--shop", "S01", "--week", "1", "--area", "voice", "--question", "ph 9876543210").status).toBe(1);
    expect(run("log", "mismatch", "--shop", "S01", "--week", "2", "--paper", "12.345", "--app", "12").status).toBe(1);
  });

  it("refuses a record that does not match the schema, with nothing written", () => {
    const before = fs.readFileSync(log, "utf8");
    expect(run("log", "price", "--shop", "S02", "--week", "2", "--choice", "pay99", "--paid", "yes", "--reason", "fair").status).toBe(1);
    expect(fs.readFileSync(log, "utf8")).toBe(before);
  });

  it("logs a mismatch and its resolution, then the week 4 measures show it explained", () => {
    expect(run("log", "mismatch", "--shop", "S02", "--week", "2", "--paper", "1200", "--app", "1199.50").status).toBe(0);
    expect(run("log", "resolve", "--shop", "S02", "--week", "2", "--id", "mm-001", "--cause", "timing_cutoff").status).toBe(0);
    const res = run("measures", "--export", exportFile, "--week", "4");
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("| Unexplained paper-book mismatch (rupees) | zero by week 4 | ₹0.00 (0 open of 1) | PASS |");
    expect(res.stdout).toContain("| Shops with at least 5 entries on 5 of 7 days | 7 of 10 | 7 of 10 | PASS |");
  });

  it("review gives INCOMPLETE until price-test records exist", () => {
    const res = run("review", "--export", exportFile, "--week", "4");
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/Decision: INCOMPLETE/);
  });

  it("price-check accepts a valid price file and rejects a bad one", () => {
    const good = path.join(dir, "price-good.json");
    const bad = path.join(dir, "price-bad.json");
    const rec = { type: "price", at: "2026-12-16T10:00:00.000Z", shopCode: "S01", week: 3, choice: "pay99", paid: true, reason: "fair" };
    fs.writeFileSync(good, JSON.stringify([rec]));
    fs.writeFileSync(bad, JSON.stringify([{ ...rec, choice: "free50" }]));
    const ok = spawnSync(process.execPath, [CLI, "price-check", good], { cwd: ROOT, encoding: "utf8" });
    const no = spawnSync(process.execPath, [CLI, "price-check", bad], { cwd: ROOT, encoding: "utf8" });
    expect(ok.status).toBe(0);
    expect(no.status).toBe(1);
  });
});
