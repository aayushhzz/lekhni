// K20 §2. Ranges are IST calendar days: start inclusive, end exclusive. Weeks start on Monday.
import { addDays } from "../briefing/briefing";
import { parseIsoDate } from "../config/tax";

export const RANGE_NAMES = ["today", "yesterday", "this_week", "last_week", "this_month", "last_month"] as const;
export type RangeName = (typeof RANGE_NAMES)[number];
export interface Span { from: string; to: string }

const ymd = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export function resolveRange(name: RangeName, today: string): Span {
  const ms = parseIsoDate(today);
  if (ms === null) throw new RangeError(`bad date ${today}`);
  const dow = new Date(ms).getUTCDay();
  const monday = addDays(today, -((dow + 6) % 7));
  const month = (offset: number) => {
    const d = new Date(ms);
    return ymd(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1));
  };
  switch (name) {
    case "today": return { from: today, to: addDays(today, 1) };
    case "yesterday": return { from: addDays(today, -1), to: today };
    case "this_week": return { from: monday, to: addDays(monday, 7) };
    case "last_week": return { from: addDays(monday, -7), to: monday };
    case "this_month": return { from: month(0), to: month(1) };
    case "last_month": return { from: month(-1), to: month(0) };
  }
}

export const inSpan = (istDayOf: string, span: Span): boolean => istDayOf >= span.from && istDayOf < span.to;
