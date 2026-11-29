// K11 §4. The sanctioned way to write a log line. It refuses any payload that could carry personal data (phone
// numbers, names, transcripts) or money. A refusal names the field, never the value.

/** Keys that may never appear in a log payload. Matched after lowercasing and removing "_" and "-". */
export const BANNED_KEY_PARTS = [
  "phone", "mobile", "msisdn", "transcript", "utterance", "audio", "amount", "paise", "rupee", "balance", "price", "total",
] as const;
export const BANNED_KEYS_EXACT = ["name", "text"] as const;
export const BANNED_KEY_SUFFIX = "name";   // customerName, shop_name, ...

const EVENT_RE = /^[a-z][a-z0-9_.]{0,63}$/;
const PHONE_RE = /(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/;
const AMOUNT_RE = /(?:₹|\bRs\.?|\bINR\b|रु\.?)\s*\d|\d\s*(?:rupay[ae]?|rupees?|रुपये|रुपए)/i;

export class LogRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LogRefused";
  }
}

export type LogSink = (line: string) => void;

export interface Logger {
  /** Writes `event` and its opaque fields (for example `shopId`). Throws LogRefused instead of writing. */
  log(event: string, fields?: Record<string, unknown>): void;
}

export function isBannedKey(key: string): boolean {
  const k = key.toLowerCase().replace(/[_-]/g, "");
  if ((BANNED_KEYS_EXACT as readonly string[]).includes(k)) return true;
  if (k.endsWith(BANNED_KEY_SUFFIX)) return true;
  return BANNED_KEY_PARTS.some((p) => k.includes(p));
}

/** Lists the problems in a payload by field path. Values are never included. */
export function problemsIn(value: unknown, path = "payload"): string[] {
  if (typeof value === "string") {
    const out: string[] = [];
    if (PHONE_RE.test(value)) out.push(`${path} looks like a phone number`);
    if (AMOUNT_RE.test(value)) out.push(`${path} looks like an amount`);
    return out;
  }
  if (Array.isArray(value)) return value.flatMap((v, i) => problemsIn(v, `${path}[${i}]`));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) =>
      isBannedKey(k) ? [`field ${path}.${k} is not allowed in logs`] : problemsIn(v, `${path}.${k}`),
    );
  }
  return [];
}

export function createLogger(sink: LogSink): Logger {
  return {
    log(event, fields = {}) {
      const problems: string[] = [];
      if (!EVENT_RE.test(event) || PHONE_RE.test(event)) problems.push("event name is not a plain event name");
      problems.push(...problemsIn(fields));
      if (problems.length > 0) throw new LogRefused(problems.join("; "));
      sink(`${event} ${JSON.stringify(fields)}`);
    },
  };
}
