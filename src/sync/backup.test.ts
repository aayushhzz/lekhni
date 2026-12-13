import { describe, expect, it } from "vitest";
import { backupDue, BACKUP_EVERY_MS } from "./backup";

describe("backupDue (K09 §4 weekly prompt)", () => {
  const now = Date.UTC(2026, 11, 13);
  it("is due when no backup was ever taken", () => {
    expect(backupDue(null, now)).toBe(true);
  });
  it("is not due within a week of the last backup", () => {
    expect(backupDue(now - BACKUP_EVERY_MS + 1000, now)).toBe(false);
  });
  it("is due once a full week has passed", () => {
    expect(backupDue(now - BACKUP_EVERY_MS, now)).toBe(true);
  });
});
