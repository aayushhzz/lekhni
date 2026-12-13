// K27. Starter item values for the three SMB presets. CLAUDE.md rule 5: presets never invent a tax rate, HSN or
// threshold. Every number below is an illustrative demo value, not a verified rate or price, so `verifiedOn` stays
// null until a person checks it against a source. A preset copies these into the shop's own item table on load.
import type { Item } from "../engine/types";

export const PRESET_SEEDS = {
  verifiedOn: null,
  note: "Illustrative demo values. Not verified against any GST notification, HSN list or price list.",
  items: {
    trader: [
      { name: "wire", aliases: ["cable", "तार"], unit: "packet", taxRatePercent: 18, defaultPaise: 145000, hsn: "8544" },
      { name: "mcb", aliases: ["switch", "breaker"], unit: "pc", taxRatePercent: 18, defaultPaise: 32000, hsn: "8536" },
      { name: "led", aliases: ["bulb", "light"], unit: "pc", taxRatePercent: 12, defaultPaise: 18000, hsn: "9405" },
      { name: "pipe", aliases: ["conduit", "पाइप"], unit: "pc", taxRatePercent: 18, defaultPaise: 9500, hsn: "3917" },
      { name: "fan", aliases: ["ceiling fan"], unit: "pc", taxRatePercent: 18, defaultPaise: 240000, hsn: "8414" },
      { name: "tape", aliases: ["insulation tape"], unit: "dozen", taxRatePercent: null, defaultPaise: 24000, hsn: null },
    ],
    service: [
      { name: "banner", aliases: ["flex", "hoarding"], unit: "pc", taxRatePercent: 18, defaultPaise: 150000, hsn: "4911" },
      { name: "standee", aliases: ["rollup"], unit: "pc", taxRatePercent: 18, defaultPaise: 220000, hsn: "9403" },
      { name: "cards", aliases: ["visiting cards"], unit: "packet", taxRatePercent: 12, defaultPaise: 85000, hsn: "4911" },
      { name: "design", aliases: ["artwork"], unit: "pc", taxRatePercent: 18, defaultPaise: 300000, hsn: "9983" },
      { name: "install", aliases: ["fitting"], unit: "pc", taxRatePercent: 18, defaultPaise: 250000, hsn: "9954" },
    ],
    retail: [
      { name: "atta", aliases: ["aata", "आटा"], unit: "kg", taxRatePercent: null, defaultPaise: 4500, hsn: null },
      { name: "chawal", aliases: ["rice", "चावल"], unit: "kg", taxRatePercent: null, defaultPaise: 6000, hsn: null },
      { name: "cheeni", aliases: ["sugar", "चीनी"], unit: "kg", taxRatePercent: null, defaultPaise: 4800, hsn: null },
      { name: "tel", aliases: ["oil", "तेल"], unit: "l", taxRatePercent: null, defaultPaise: 14000, hsn: null },
      { name: "dal", aliases: ["daal", "दाल"], unit: "kg", taxRatePercent: null, defaultPaise: 13000, hsn: null },
      { name: "doodh", aliases: ["milk", "दूध"], unit: "l", taxRatePercent: null, defaultPaise: 6600, hsn: null },
    ],
  } satisfies Record<"trader" | "service" | "retail", Item[]>,
};
