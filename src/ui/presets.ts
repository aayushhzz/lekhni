// 3 switchable Indian SMB presets (Anchor: B2B Trader / Wholesaler, plus Service / Contractor & Retail Shop).
import type { Item, Lang, TaxStatus } from "../engine/types";
import type { BusinessType, Profile } from "./state";

export interface BusinessPreset {
  id: BusinessType;
  title: string;
  subtitle: string;
  badge: string;
  shop: { id: string; prefix: string; taxStatus: TaxStatus };
  profile: Profile;
  items: Item[];
  quickPrompts: Record<Lang, string[]>;
}

export const BUSINESS_PRESETS: Record<BusinessType, BusinessPreset> = {
  trader: {
    id: "trader",
    title: "B2B Trader / Wholesaler",
    subtitle: "Credit cycles, GST invoices & supplier payables",
    badge: "Trader",
    shop: { id: "demo-trader-1", prefix: "ME", taxStatus: "regular" },
    profile: {
      name: "Mehta Electricals & Hardware",
      address: "Industrial Estate, Phase 2, Pune",
      phone: "9822011223",
      gstin: "27AABFM1234C1Z5",
      stateCode: "27",
      upiId: "mehtaelectricals@upi",
    },
    items: [
      { name: "wire", aliases: ["cable", "तार"], unit: "packet", taxRatePercent: 18, defaultPaise: 145000, hsn: "8544" },
      { name: "mcb", aliases: ["switch", "breaker"], unit: "pc", taxRatePercent: 18, defaultPaise: 32000, hsn: "8536" },
      { name: "led", aliases: ["bulb", "light"], unit: "pc", taxRatePercent: 12, defaultPaise: 18000, hsn: "9405" },
      { name: "pipe", aliases: ["conduit", "पाइप"], unit: "pc", taxRatePercent: 18, defaultPaise: 9500, hsn: "3917" },
      { name: "fan", aliases: ["ceiling fan"], unit: "pc", taxRatePercent: 18, defaultPaise: 240000, hsn: "8414" },
      { name: "tape", aliases: ["insulation tape"], unit: "dozen", taxRatePercent: null, defaultPaise: 24000, hsn: null },
    ],
    quickPrompts: {
      en: [
        "Morning briefing",
        "Cash check",
        "What should I do?",
        "Patel Contractors ko 5 packet wire udhaar",
      ],
      hinglish: [
        "Morning briefing sunao",
        "Cash check karo",
        "Kya karna chahiye?",
        "Patel Contractors ko 5 packet wire udhaar",
      ],
      hi: [
        "सुबह का हिसाब सुनाओ",
        "कैश चेक करो",
        "क्या करना चाहिए?",
        "पटेल कॉन्ट्रैक्टर्स को 5 पैकेट वायर उधार",
      ],
    },
  },
  service: {
    id: "service",
    title: "Service / Contractor",
    subtitle: "Client milestones, job bills & vendor payouts",
    badge: "Service",
    shop: { id: "demo-service-1", prefix: "AP", taxStatus: "regular" },
    profile: {
      name: "Apex Print & Signage Studio",
      address: "MG Road, Indiranagar, Bengaluru",
      phone: "9845099887",
      gstin: "29AABCA5678D1Z2",
      stateCode: "29",
      upiId: "apexprint@upi",
    },
    items: [
      { name: "banner", aliases: ["flex", "hoarding"], unit: "pc", taxRatePercent: 18, defaultPaise: 150000, hsn: "4911" },
      { name: "standee", aliases: ["rollup"], unit: "pc", taxRatePercent: 18, defaultPaise: 220000, hsn: "9403" },
      { name: "cards", aliases: ["visiting cards"], unit: "packet", taxRatePercent: 12, defaultPaise: 85000, hsn: "4911" },
      { name: "design", aliases: ["artwork"], unit: "pc", taxRatePercent: 18, defaultPaise: 300000, hsn: "9983" },
      { name: "install", aliases: ["fitting"], unit: "pc", taxRatePercent: 18, defaultPaise: 250000, hsn: "9954" },
    ],
    quickPrompts: {
      en: [
        "Morning briefing",
        "Cash check",
        "What should I do?",
        "Kiran Events ko 4 pc standee udhaar",
      ],
      hinglish: [
        "Morning briefing sunao",
        "Cash check karo",
        "Kya karna chahiye?",
        "Kiran Events ko 4 pc standee udhaar",
      ],
      hi: [
        "सुबह का हिसाब सुनाओ",
        "कैश चेक करो",
        "क्या करना चाहिए?",
        "किरण इवेंट्स को 4 स्टैंडी उधार",
      ],
    },
  },
  retail: {
    id: "retail",
    title: "Retail / Kirana Shop",
    subtitle: "Fast counter billing, regular khata & stock",
    badge: "Retail",
    shop: { id: "demo-retail-1", prefix: "SK", taxStatus: "unregistered" },
    profile: {
      name: "Sharma Kirana & General Store",
      address: "Main Market, Sector 14, Gurugram",
      phone: "9876543210",
      gstin: null,
      stateCode: null,
      upiId: "sharmakirana@upi",
    },
    items: [
      { name: "atta", aliases: ["aata", "आटा"], unit: "kg", taxRatePercent: null, defaultPaise: 4500, hsn: null },
      { name: "chawal", aliases: ["rice", "चावल"], unit: "kg", taxRatePercent: null, defaultPaise: 6000, hsn: null },
      { name: "cheeni", aliases: ["sugar", "चीनी"], unit: "kg", taxRatePercent: null, defaultPaise: 4800, hsn: null },
      { name: "tel", aliases: ["oil", "तेल"], unit: "l", taxRatePercent: null, defaultPaise: 14000, hsn: null },
      { name: "dal", aliases: ["daal", "दाल"], unit: "kg", taxRatePercent: null, defaultPaise: 13000, hsn: null },
      { name: "doodh", aliases: ["milk", "दूध"], unit: "l", taxRatePercent: null, defaultPaise: 6600, hsn: null },
    ],
    quickPrompts: {
      en: [
        "Morning briefing",
        "Cash check",
        "What should I do?",
        "Sharma ji ko 2 kg atta udhaar",
      ],
      hinglish: [
        "Morning briefing sunao",
        "Cash check karo",
        "Kya karna chahiye?",
        "Sharma ji ko 2 kilo atta udhaar",
      ],
      hi: [
        "सुबह का हिसाब सुनाओ",
        "कैश चेक करो",
        "क्या करना चाहिए?",
        "शर्मा जी को 2 किलो आटा उधार",
      ],
    },
  },
};

export const PRESET_LIST: BusinessPreset[] = [
  BUSINESS_PRESETS.trader,
  BUSINESS_PRESETS.service,
  BUSINESS_PRESETS.retail,
];
