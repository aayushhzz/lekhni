// K19 §6. First-open delivery: is today's briefing due, and the one record that marks it shown.
// Pure: the clock comes in as nowMs, and the caller writes the returned shop. Reads change nothing else.
import type { Shop } from "../engine/types";

const IST_OFFSET_MS = 19_800_000;
export const BRIEFING_HOUR_IST = 5;

/** The IST calendar day (YYYY-MM-DD) and hour (0–23) at an instant (B1: IST, not UTC). */
export function istDayAndHour(nowMs: number): { day: string; hour: number } {
  const ist = new Date(nowMs + IST_OFFSET_MS);
  return { day: ist.toISOString().slice(0, 10), hour: ist.getUTCHours() };
}

/** Due on the first open of an IST day at or after 05:00, once per date (lastBriefingDate). */
export function briefingDue(shop: Pick<Shop, "lastBriefingDate">, nowMs: number): boolean {
  const { day, hour } = istDayAndHour(nowMs);
  return hour >= BRIEFING_HOUR_IST && shop.lastBriefingDate !== day;
}

/** Returns the shop with today's date recorded. The input is not changed. */
export function markBriefingShown(shop: Shop, nowMs: number): Shop {
  return { ...shop, lastBriefingDate: istDayAndHour(nowMs).day };
}
