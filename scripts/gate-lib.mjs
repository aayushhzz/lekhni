// Pilot gate status (K12 §2, K13 §1). A gate file counts as PASS only when someone has signed it:
// it has a ticked "[x] PASSED" box and no unfilled blanks ("____"). A blank or template file is PENDING.
// Mere existence is never a pass.
export const BLANK = /_{4,}/;
export const PASSED_BOX = /\[x\] PASSED/i;

export function gateStatus(text) {
  if (typeof text !== "string" || text.trim() === "") return "PENDING";
  if (BLANK.test(text)) return "PENDING";
  return PASSED_BOX.test(text) ? "PASS" : "PENDING";
}

/** Why a gate file is still pending, for the gate report. */
export function gateReason(text) {
  if (typeof text !== "string" || text.trim() === "") return "missing or empty";
  const why = [];
  if (BLANK.test(text)) why.push("has unfilled blanks");
  if (!PASSED_BOX.test(text)) why.push("no ticked [x] PASSED box");
  return why.join(", ") || "";
}
