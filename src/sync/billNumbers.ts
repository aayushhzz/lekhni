// K09 §3. Provisional bill numbers issued offline, and final gapless numbers assigned in order at sync (K02 §6).
// Pure: the device id, times and the server's last final number are passed in.

export interface IssuedBill {
  /** The provisional number the device printed, e.g. KB/2026-27/P-7XQ2-1. */
  provisional: string;
  /** ISO-8601 with offset, passed in when the bill was issued. */
  issuedAt: string;
  deviceId: string;
  /** The device's own 1-based counter. */
  seq: number;
}

/** Last four characters of the device id (ULID tail, Crockford base32). Short enough to print on a bill. */
export function deviceCode(deviceId: string): string {
  return deviceId.slice(-4);
}

export function provisionalNumber(prefix: string, fy: string, deviceId: string, seq: number): string {
  return `${prefix}/${fy}/P-${deviceCode(deviceId)}-${seq}`;
}

const PROVISIONAL = /^[A-Z][A-Z0-9]*\/\d{4}-\d{2}\/P-[0-9A-Z]{4}-\d+$/;

/** True for a number the device issued offline. The bill shows "provisional" and is not final until it is replaced. */
export function isProvisionalNumber(n: string): boolean {
  return PROVISIONAL.test(n);
}

/**
 * Final numbers for provisional bills, in issue order: by time, then device id, then the device's own counter.
 * Numbers continue after `lastFinal` with no gaps. A provisional number seen twice (a retried batch) gets one final number.
 * shortcut: the K09 §3 "same slot taken, move to the next free number" branch is not built; numbers come only from this
 * one counter, so two devices cannot claim the same slot. Add it if a device ever sends a final number itself.
 */
export function assignFinalNumbers(
  prefix: string,
  fy: string,
  lastFinal: number,
  bills: IssuedBill[],
): Map<string, string> {
  const sorted = [...bills].sort(
    (a, b) =>
      Date.parse(a.issuedAt) - Date.parse(b.issuedAt) ||
      (a.deviceId < b.deviceId ? -1 : a.deviceId > b.deviceId ? 1 : 0) ||
      a.seq - b.seq,
  );
  const out = new Map<string, string>();
  let n = lastFinal;
  for (const b of sorted) {
    if (out.has(b.provisional)) continue;
    n += 1;
    out.set(b.provisional, `${prefix}/${fy}/${String(n).padStart(4, "0")}`);
  }
  return out;
}
