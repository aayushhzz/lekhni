// K02 §1. All money is integer paise (L1). Formatting is for display only, never for storage.

export type Paise = number;

export function assertPaise(value: number): Paise {
  if (!Number.isSafeInteger(value)) throw new RangeError(`money must be safe integer paise, got ${value}`);
  return value;
}

/** Indian grouping: ₹1,20,000. Whole rupees show no decimals unless alwaysPaise is set (bills use alwaysPaise). */
export function formatINR(paise: Paise, opts: { alwaysPaise?: boolean } = {}): string {
  assertPaise(paise);
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  const rupees = String(Math.floor(abs / 100));
  const frac = abs % 100;

  let grouped = rupees;
  if (rupees.length > 3) {
    let rest = rupees.slice(0, -3);
    const parts: string[] = [];
    while (rest.length > 2) {
      parts.unshift(rest.slice(-2));
      rest = rest.slice(0, -2);
    }
    if (rest) parts.unshift(rest);
    grouped = `${parts.join(",")},${rupees.slice(-3)}`;
  }

  const showPaise = opts.alwaysPaise === true || frac !== 0;
  return `${sign}₹${grouped}${showPaise ? `.${String(frac).padStart(2, "0")}` : ""}`;
}
