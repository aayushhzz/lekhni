// 3 switchable Indian SMB presets (Anchor: B2B Trader / Wholesaler, plus Service / Contractor & Retail Shop).
import type { Item, Lang, TaxStatus } from "../engine/types";
import type { BusinessType, Profile } from "./state";
import { PRESET_SEEDS } from "../config/presetSeeds";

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
    items: PRESET_SEEDS.items.trader,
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
    items: PRESET_SEEDS.items.service,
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
    items: PRESET_SEEDS.items.retail,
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
