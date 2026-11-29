// Parser expectations (specs/K04 §1, K13 §3). Only keys present in `expect` are checked.
import type { Command } from "../src/parser/types";

export interface ParseExpect {
  intent?: Command["intent"];
  customer?: string | null;
  items?: { name: string | null; qty: number | null; unit: string | null }[];
  amountPaise?: number | null;
  credit?: boolean | null;
  reason?: string;
}

export const EXPECT_KEYS: (keyof ParseExpect)[] = ["intent", "customer", "items", "amountPaise", "credit", "reason"];

export interface ParseScenario {
  id: string;
  utterance: string;
  expect: ParseExpect;
}

/** Returns human-readable mismatches. Empty array means the command matches. */
export function checkParse(e: ParseExpect, c: Command): string[] {
  const f: string[] = [];
  const got = c as Record<string, unknown>;
  if (e.intent !== undefined && c.intent !== e.intent) f.push(`intent: want ${e.intent}, got ${c.intent}`);
  if (e.customer !== undefined && got.customer !== e.customer) f.push(`customer: want ${e.customer}, got ${got.customer}`);
  if (e.amountPaise !== undefined && got.amountPaise !== e.amountPaise) f.push(`amountPaise: want ${e.amountPaise}, got ${got.amountPaise}`);
  if (e.credit !== undefined && got.credit !== e.credit) f.push(`credit: want ${e.credit}, got ${got.credit}`);
  if (e.reason !== undefined && got.reason !== e.reason) f.push(`reason: want ${e.reason}, got ${got.reason}`);
  if (e.items !== undefined) {
    if (!Array.isArray(got.items)) {
      f.push(`items: want ${JSON.stringify(e.items)}, got ${JSON.stringify(got.items)}`);
    } else {
      const items = got.items as { name: string | null; qty: number | null; unit: string | null }[];
      const same =
        items.length === e.items.length &&
        items.every((it, idx) => {
          const want = e.items![idx];
          return it.name === want.name && it.qty === want.qty && it.unit === want.unit;
        });
      if (!same) f.push(`items: want ${JSON.stringify(e.items)}, got ${JSON.stringify(items)}`);
    }
  }
  return f;
}
