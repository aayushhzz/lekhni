// K10 §2. Onboarding steps, skip rules, tax-status options and what the home screen still lacks.
// Pure logic. No screen is built here; the UI reads these values.
import type { TaxStatus } from "../engine/types";
import type { ShopProfile } from "../shop/shop";

export type StepId =
  | "name_town"
  | "tax_status"
  | "gstin_state"   // only if registered
  | "bill_prefix"
  | "upi"
  | "items"
  | "first_sale";

export const ONBOARDING_ORDER: StepId[] = [
  "name_town", "tax_status", "gstin_state", "bill_prefix", "upi", "items", "first_sale",
];

/** K10 §2: every step can be skipped except the shop name and the tax status. */
export const REQUIRED_STEPS: ReadonlySet<StepId> = new Set<StepId>(["name_town", "tax_status"]);

/** K10 §2 step 7: "10 saamaan dalein". */
export const ITEM_TARGET = 10;

/** Pre-selected on the tax question. The owner still has to confirm the answer; it is not saved until they do. */
export const DEFAULT_TAX_STATUS: TaxStatus = "unregistered";

export const TAX_OPTIONS: ReadonlyArray<{ value: TaxStatus; label: string; explanation: string }> = [
  {
    value: "unregistered",
    label: "GST registered nahi hai",
    explanation: "Chhoti dukaan jiska GST number nahi hai. Bill par GST nahi dikhega.",
  },
  {
    value: "composition",
    label: "Composition scheme",
    explanation: "GST ki ek simple scheme. Customers se GST alag se nahi liya jaata. Exact bill format accountant se confirm karein.",
  },
  {
    value: "regular",
    label: "Regular GST registered",
    explanation: "Aapka GSTIN hai aur bill par har item ka GST dikhta hai. GSTIN aur state chahiye.",
  },
];

export function applicableSteps(taxStatus: TaxStatus | null): StepId[] {
  return ONBOARDING_ORDER.filter((s) => s !== "gstin_state" || taxStatus === "regular" || taxStatus === "composition");
}

/** Whether the flow may skip a step. Required steps cannot be skipped. */
export function canSkip(step: StepId): boolean {
  return !REQUIRED_STEPS.has(step);
}

/** Skipping only moves the flow on. A skipped step still shows on the home screen until it is done (K10 §2). */
export function skipStep(skipped: StepId[], step: StepId): StepId[] {
  if (!canSkip(step)) throw new Error(`${step} cannot be skipped`);
  return skipped.includes(step) ? skipped : [...skipped, step];
}

/** Item form: tax rate and HSN only for regular shops. The app says so instead of asking (K10 §2 step 7). */
export function itemFormFields(taxStatus: TaxStatus | null): { taxRate: boolean; hsn: boolean; note: string | null } {
  if (taxStatus === "regular") return { taxRate: true, hsn: true, note: null };
  return {
    taxRate: false,
    hsn: false,
    note: "GST rate aur HSN sirf regular GST shop ke liye hain. Aapki shop ke liye yeh nahi poochhe jaayenge.",
  };
}

export interface OnboardingInput {
  profile: ShopProfile;
  itemCount: number;
  firstSaleDone: boolean;
}

export function stepDone(step: StepId, input: OnboardingInput): boolean {
  const p = input.profile;
  switch (step) {
    case "name_town": return p.name !== null;
    case "tax_status": return p.taxStatus !== null;
    case "gstin_state": return p.gstin !== null && p.stateName !== null;
    case "bill_prefix": return p.prefix !== "";
    case "upi": return true;            // optional: never shown as missing
    case "items": return input.itemCount >= ITEM_TARGET;
    case "first_sale": return input.firstSaleDone;
  }
}

/** Items the home screen says are still missing (K10 §2). Optional steps never appear here. */
const NUDGE: Partial<Record<StepId, string>> = {
  items: "Item table adhoora hai",
  first_sale: "Pehli bikri abhi baaki hai",
  gstin_state: "GSTIN aur state bharna baaki hai",
};

export function missingSteps(input: OnboardingInput): { step: StepId; text: string }[] {
  const out: { step: StepId; text: string }[] = [];
  for (const step of applicableSteps(input.profile.taxStatus)) {
    if (step === "upi" || step === "bill_prefix") continue;
    const text = NUDGE[step];
    if (text && !stepDone(step, input)) out.push({ step, text });
  }
  return out;
}
