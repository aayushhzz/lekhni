// K17 §6.1. Which bill actions appear, in which group. Pure: the view decides the flags from the bill and profile.
export type BillActionGroup = "share" | "pay" | "cancel";

export interface BillActionFlags {
  issued: boolean;   // a cancelled bill has no share, pay or cancel actions
  hasPhone: boolean; // WhatsApp needs a consented customer phone (L8)
  hasUpi: boolean;   // a payment request needs a valid UPI id
}

/** Ordered groups; a group with no actions is left out. */
export function billActionGroups(f: BillActionFlags): { group: BillActionGroup; actions: string[] }[] {
  const groups = [
    { group: "share" as const, actions: f.issued ? ["pdf", ...(f.hasPhone ? ["whatsapp"] : []), "copy", "share"] : ["pdf"] },
    { group: "pay" as const, actions: f.issued && f.hasUpi ? ["upi"] : [] },
    { group: "cancel" as const, actions: f.issued ? ["cancel"] : [] },
  ];
  return groups.filter((g) => g.actions.length > 0);
}
