// K27 §3. The onboarding preset choice: the three SMB presets, their starter item tables and the default type.
// Pure logic. The screen lives in src/ui/app.ts; the preset data lives in src/ui/presets.ts and src/config/presetSeeds.ts.
import type { Item } from "../engine/types";
import { BUSINESS_PRESETS, PRESET_LIST } from "../ui/presets";
import type { BusinessType } from "../ui/state";

export const DEFAULT_BUSINESS_TYPE: BusinessType = "trader";

export interface PresetChoice {
  id: BusinessType;
  title: string;
  subtitle: string;
  badge: string;
}

/** Onboarding step 1 shows these three cards, in this order. */
export const PRESET_CHOICES: PresetChoice[] = PRESET_LIST.map(({ id, title, subtitle, badge }) => ({ id, title, subtitle, badge }));

/** A copy of the preset's starter items, so the shop's own table never shares arrays with the preset. */
export function starterItemsFor(type: BusinessType): Item[] {
  return BUSINESS_PRESETS[type].items.map((it) => ({ ...it, aliases: [...it.aliases] }));
}
