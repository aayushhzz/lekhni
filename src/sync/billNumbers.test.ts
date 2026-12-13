// K09 §3, §7. Provisional bill numbers are replaced by final numbers in order at sync.
import { describe, expect, it } from "vitest";
import { assignFinalNumbers, deviceCode, isProvisionalNumber, provisionalNumber, type IssuedBill } from "./billNumbers";

const A = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const B = "01BX5ZZKBKACTAV9WEVGEMMVRY";

const bill = (deviceId: string, seq: number, issuedAt: string): IssuedBill => ({
  provisional: provisionalNumber("KB", "2026-27", deviceId, seq),
  issuedAt,
  deviceId,
  seq,
});

describe("provisional numbers (K09 §3)", () => {
  it("format is PREFIX/FY/P-<deviceCode>-<n>, and only that format counts as provisional", () => {
    expect(deviceCode(A)).toBe("5FAV");
    expect(provisionalNumber("KB", "2026-27", A, 3)).toBe("KB/2026-27/P-5FAV-3");
    expect(isProvisionalNumber("KB/2026-27/P-5FAV-3")).toBe(true);
    expect(isProvisionalNumber("KB/2026-27/0003")).toBe(false);
    expect(isProvisionalNumber("KB/2026-27/P-5FAV-x")).toBe(false);
  });
});

describe("provisional bill replaced by a final number in order (K09 §7)", () => {
  it("two devices' offline bills get final numbers 0001.. in issue-time order, with no gaps", () => {
    const bills = [
      bill(A, 1, "2026-11-29T10:00:00+05:30"),
      bill(B, 1, "2026-11-29T10:01:00+05:30"),
      bill(A, 2, "2026-11-29T10:02:00+05:30"),
      bill(B, 2, "2026-11-29T10:03:00+05:30"),
    ];
    const finals = assignFinalNumbers("KB", "2026-27", 0, bills);
    expect(finals.get(bills[0].provisional)).toBe("KB/2026-27/0001");
    expect(finals.get(bills[1].provisional)).toBe("KB/2026-27/0002");
    expect(finals.get(bills[2].provisional)).toBe("KB/2026-27/0003");
    expect(finals.get(bills[3].provisional)).toBe("KB/2026-27/0004");
  });

  it("order uses time across offsets, not the text of the timestamp", () => {
    // 10:30 IST is 05:00 UTC, which is earlier than 06:00 UTC even though its text sorts later.
    const late = bill(A, 1, "2026-11-29T06:00:00Z");
    const early = bill(B, 1, "2026-11-29T10:30:00+05:30");
    const finals = assignFinalNumbers("KB", "2026-27", 0, [late, early]);
    expect(finals.get(early.provisional)).toBe("KB/2026-27/0001");
    expect(finals.get(late.provisional)).toBe("KB/2026-27/0002");
  });

  it("numbering continues after the server's last final number", () => {
    const finals = assignFinalNumbers("KB", "2026-27", 7, [bill(A, 1, "2026-11-29T10:00:00+05:30")]);
    expect([...finals.values()]).toEqual(["KB/2026-27/0008"]);
  });

  it("a retried batch that repeats a provisional number gets one final number, and no slot is skipped", () => {
    const b1 = bill(A, 1, "2026-11-29T10:00:00+05:30");
    const b2 = bill(A, 2, "2026-11-29T10:01:00+05:30");
    const finals = assignFinalNumbers("KB", "2026-27", 0, [b1, b2, b1]);
    expect(finals.size).toBe(2);
    expect(finals.get(b1.provisional)).toBe("KB/2026-27/0001");
    expect(finals.get(b2.provisional)).toBe("KB/2026-27/0002");
  });

  it("same issue time on one device keeps that device's own order", () => {
    const same = "2026-11-29T10:00:00+05:30";
    const finals = assignFinalNumbers("KB", "2026-27", 0, [bill(A, 2, same), bill(A, 1, same)]);
    expect(finals.get(bill(A, 1, same).provisional)).toBe("KB/2026-27/0001");
    expect(finals.get(bill(A, 2, same).provisional)).toBe("KB/2026-27/0002");
  });
});
