// K08 §3, K14 §1. Haptic tick for confirmed ledger writes. Skipped silently where the device has no vibration.
// Pure apart from the call it is given: nothing is thrown, and nothing is stored.

/** Vibrates for `ms` when the device supports it. Returns false (never throws) when it does not. */
export function hapticTick(nav: { vibrate?: (pattern: number) => boolean } | undefined, ms = 25): boolean {
  if (!nav || typeof nav.vibrate !== "function") return false;
  try {
    return nav.vibrate(ms) === true;
  } catch {
    return false;
  }
}
