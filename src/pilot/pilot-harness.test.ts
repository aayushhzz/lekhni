// Harness self-test (K13 §8) for the pilot kit: a deliberately bad export must fail the measures and the exit review.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { computeMeasures, decideExit, validateExport } from "../../scripts/pilot/lib.mjs";

const ROOT = path.resolve(__dirname, "../..");
const CLI = path.join(ROOT, "scripts/pilot.mjs");

const good = () => ({
  format: "lekhni-pilot-export",
  version: 1,
  pilotStart: "2026-12-07",
  shops: Array.from({ length: 10 }, (_, s) => ({
    shopCode: `S${String(s + 1).padStart(2, "0")}`,
    entries: [21, 22, 23, 24, 25].flatMap((d) =>
      Array.from({ length: 5 }, (_, i) => ({
        id: `S${s}-${d}-${i}`,
        customerId: null,
        kind: "cash_sale",
        amountPaise: 4000,
        createdAt: `${new Date(Date.parse("2026-12-07") + d * 86_400_000).toISOString().slice(0, 10)}T04:30:00.000Z`,
        source: "voice",
        reversesEntryId: null,
        confirmedByUser: true,
      })),
    ),
  })),
});

describe("a deliberately bad export fails the pilot checks", () => {
  it("the clean fake export is accepted (control)", () => {
    expect(validateExport(good())).toEqual([]);
  });

  it("a float amount, a personal field, a name for a shop and an unconfirmed entry each fail validation", () => {
    const floatDoc = good();
    (floatDoc.shops[0].entries[0] as Record<string, unknown>).amountPaise = 40.5;
    expect(validateExport(floatDoc).join()).toMatch(/integer number of paise/);

    const personal = good();
    (personal.shops[0].entries[0] as Record<string, unknown>).customerName = "Sharma ji";
    expect(validateExport(personal).join()).toMatch(/"customerName" is not allowed/);

    const named = good();
    named.shops[0].shopCode = "Sharma General Store";
    expect(validateExport(named).join()).toMatch(/opaque code/);

    const unconfirmed = good();
    (unconfirmed.shops[0].entries[0] as Record<string, unknown>).confirmedByUser = false;
    expect(validateExport(unconfirmed).join()).toMatch(/not confirmed/);
  });

  it("the measures are not computed from a bad export: the CLI exits 1 and prints no measures", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lekhni-harness-"));
    const file = path.join(dir, "bad.json");
    const bad = good();
    (bad.shops[0].entries[0] as Record<string, unknown>).amountPaise = 40.5;
    fs.writeFileSync(file, JSON.stringify(bad));
    const res = spawnSync(process.execPath, [CLI, "measures", "--export", file, "--week", "4", "--log", path.join(dir, "none.jsonl")], {
      cwd: ROOT,
      encoding: "utf8",
    });
    fs.rmSync(dir, { recursive: true, force: true });
    expect(res.status).toBe(1);
    expect(res.stdout).not.toMatch(/\| Measure \|/);
    expect(res.stderr).toMatch(/export problems/);
  });

  it("the exit review does not give GO on a bad export (the CLI refuses, and no decision is printed)", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lekhni-harness-"));
    const file = path.join(dir, "bad.json");
    const bad = good();
    bad.shops[0].shopCode = "Sharma";
    fs.writeFileSync(file, JSON.stringify(bad));
    const res = spawnSync(process.execPath, [CLI, "review", "--export", file, "--week", "4", "--log", path.join(dir, "none.jsonl")], {
      cwd: ROOT,
      encoding: "utf8",
    });
    fs.rmSync(dir, { recursive: true, force: true });
    expect(res.status).toBe(1);
    expect(res.stdout).not.toMatch(/Decision:/);
  });

  it("if bad data reached the exit checker anyway, it would not say GO: the rules are independent", () => {
    // A bad export with money trouble: no price test yet and a mismatch unexplained.
    const r = computeMeasures({ exportDoc: good(), records: [], week: 4 });
    expect(decideExit({ ...r.exit, unexplainedPaise: 50 }).decision).not.toBe("GO");
    expect(decideExit(r.exit).decision).toBe("INCOMPLETE");
  });
});
