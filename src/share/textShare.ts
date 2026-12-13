// K17 §1.1. One path for sharing bill text: the device share sheet, then a copy fallback.
// A cancelled share is quiet. Any other share failure falls back to copying the text, and the caller says so.
export interface TextShareEnv {
  share?: (data: { text: string }) => Promise<void>;
  copy: (text: string) => Promise<void>;
}

// shared: the share sheet took it. cancelled: the user closed the sheet. copied: text is on the clipboard
// (no share sheet, or it failed). copy_failed: neither worked.
export type TextShareResult = "shared" | "cancelled" | "copied" | "share_failed_copied" | "copy_failed";

function isAbort(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { name?: string }).name === "AbortError";
}

export async function shareText(text: string, env: TextShareEnv): Promise<TextShareResult> {
  let shareFailed = false;
  if (env.share) {
    try {
      await env.share({ text });
      return "shared";
    } catch (e) {
      if (isAbort(e)) return "cancelled";
      shareFailed = true;
    }
  }
  try {
    await env.copy(text);
    return shareFailed ? "share_failed_copied" : "copied";
  } catch {
    // why: the clipboard is blocked here; the caller shows one line and the text stays on screen.
    return "copy_failed";
  }
}
