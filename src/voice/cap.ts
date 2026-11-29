// K06 §3. Per-shop daily cap on cloud speech spend. In-memory: persistence belongs to the sync layer (K09).
// The caller passes the day key ("YYYY-MM-DD" in the shop's zone). This module never reads the clock.
import { assertPaise, type Paise } from "../domain/money";

export class DailyCostCap {
  private readonly spent = new Map<string, Paise>();

  constructor(readonly capPaise: Paise) {
    assertPaise(capPaise);
    if (capPaise < 0) throw new RangeError("cap must not be negative");
  }

  spentOn(shopId: string, dayKey: string): Paise {
    return this.spent.get(this.key(shopId, dayKey)) ?? 0;
  }

  /** True when one more call with this ceiling still fits under the cap. */
  allows(shopId: string, dayKey: string, ceilingPaise: Paise): boolean {
    assertPaise(ceilingPaise);
    return this.spentOn(shopId, dayKey) + ceilingPaise <= this.capPaise;
  }

  record(shopId: string, dayKey: string, costPaise: Paise): void {
    assertPaise(costPaise);
    if (costPaise < 0) throw new RangeError("cost must not be negative");
    const k = this.key(shopId, dayKey);
    this.spent.set(k, (this.spent.get(k) ?? 0) + costPaise);
  }

  private key(shopId: string, dayKey: string): string {
    return `${shopId}|${dayKey}`;
  }
}
