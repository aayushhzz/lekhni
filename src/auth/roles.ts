// K10 §1, §5. One table of what each role may write. Checked in writes.ts before any write, never only in the UI.
import { AuthError, type Role } from "./types";

export type WriteAction =
  | "shop.setup"        // name, town, prefix, UPI, GSTIN, state
  | "shop.tax_status"   // tax status (owner only, K10 §1)
  | "item.write"        // item table (setup)
  | "member.manage"     // add family members, sign out all devices
  | "customer.write"    // add a customer, save a phone number (after consent)
  | "customer.delete"   // erase a customer's name and phone (K11 §1)
  | "sale.record"       // credit or cash sale entry
  | "payment.record"
  | "reversal.record"   // undo of a plain entry
  | "bill.issue"
  | "bill.cancel"       // limited for counter by age (below)
  | "data.delete_all";  // wipe this device's app data (K11 §3)

const OWNER_ONLY: ReadonlySet<WriteAction> = new Set<WriteAction>([
  "shop.setup", "shop.tax_status", "item.write", "member.manage", "customer.delete", "data.delete_all",
]);

/** K10 §5: a counter user cannot cancel a bill issued more than a day ago. */
export const COUNTER_CANCEL_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Throws `forbidden` if the role may not do the action. For bill.cancel by a counter, `billAgeMs` is required
 * and must be within the window. Owner has no age limit.
 */
export function authorize(role: Role, action: WriteAction, billAgeMs?: number): void {
  if (role === "owner") return;
  if (OWNER_ONLY.has(action)) throw new AuthError(`counter cannot ${action}`, "forbidden");
  if (action === "bill.cancel") {
    if (billAgeMs === undefined || billAgeMs < 0 || billAgeMs > COUNTER_CANCEL_WINDOW_MS) {
      throw new AuthError("counter can only cancel a bill issued within the last day", "forbidden");
    }
  }
}
