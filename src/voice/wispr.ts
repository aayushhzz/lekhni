// Pure, testable Wispr Flow hands-free dictation controller for Lekhni.
// Detects bulk dictation injection (paste, replacement, >=4 char delta, or rapid burst >=6 chars/120ms)
// and auto-submits after a 350ms settle debounce without interfering with normal 1-char human typing.

export const WISPR_SETTLE_MS = 350;
export const WISPR_BURST_WINDOW_MS = 120;
export const WISPR_MIN_BULK_DELTA = 4;
export const WISPR_MIN_BURST_CHARS = 6;

export type WisprTriggerReason = "paste" | "replacement" | "bulk-delta" | "rapid-burst";

export interface WisprInputSample {
  value: string;
  inputType?: string;
  data?: string | null;
}

export interface WisprDetectorOptions {
  enabled?: boolean;
  settleMs?: number;
  burstWindowMs?: number;
  minBulkDelta?: number;
  minBurstChars?: number;
  resetOnSubmit?: boolean;
  onAutoSubmit: (text: string) => void;
  onDetect?: (reason: WisprTriggerReason, text: string) => void;
  now?: () => number;
}

interface BurstEntry {
  at: number;
  chars: number;
}

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

function isTruthyContentEditable(val: unknown): boolean {
  if (val === true) return true;
  if (typeof val !== "string") return false;
  const norm = val.trim().toLowerCase();
  return norm === "" || norm === "true" || norm === "plaintext-only";
}

interface TargetLike {
  tagName?: unknown;
  nodeName?: unknown;
  isContentEditable?: unknown;
  contentEditable?: unknown;
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => unknown;
  parentElement?: TargetLike | null;
  parentNode?: TargetLike | null;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const start = target as TargetLike;

  if (typeof start.closest === "function") {
    try {
      if (
        start.closest(
          "input, textarea, select, [contenteditable=''], [contenteditable='true'], [contenteditable='plaintext-only']",
        )
      ) {
        return true;
      }
    } catch {
      /* ignore selector errors on custom mocks */
    }
  }

  let cur: TargetLike | null | undefined = start;
  for (let depth = 0; cur && depth < 32; depth += 1) {
    const rawTag = typeof cur.tagName === "string" ? cur.tagName : typeof cur.nodeName === "string" ? cur.nodeName : "";
    const tag = rawTag.toUpperCase();
    if (EDITABLE_TAGS.has(tag)) return true;
    if (cur.isContentEditable === true || isTruthyContentEditable(cur.contentEditable)) return true;
    if (typeof cur.getAttribute === "function") {
      try {
        if (isTruthyContentEditable(cur.getAttribute("contenteditable"))) return true;
      } catch {
        /* ignore getAttribute errors */
      }
    }
    cur = cur.parentElement ?? cur.parentNode;
  }

  return false;
}

function isPrintableKey(key: string): boolean {
  if (!key) return false;
  const cps = Array.from(key);
  if (cps.length !== 1) return false;
  const cp = cps[0].codePointAt(0) ?? 0;
  // Exclude ASCII C0/DEL control chars and whitespace-only keys (e.g. Space scrolls/clicks buttons)
  if (cp < 0x20 || cp === 0x7f) return false;
  return key.trim().length > 0;
}

/**
 * Returns true only when the user is NOT focused inside an <input>, <textarea>, <select>,
 * or contentEditable element, and presses a printable key or paste (Cmd/Ctrl+V).
 */
export function shouldCaptureIdleKey(target: EventTarget | null, key: string, metaOrCtrl: boolean): boolean {
  if (isEditableElement(target)) return false;

  const isPaste = (metaOrCtrl && key.toLowerCase() === "v") || key === "Paste";
  if (isPaste) return true;

  if (metaOrCtrl) return false;
  return isPrintableKey(key);
}

export class WisprDetector {
  private _enabled: boolean;
  private readonly settleMs: number;
  private readonly burstWindowMs: number;
  private readonly minBulkDelta: number;
  private readonly minBurstChars: number;
  private readonly resetOnSubmit: boolean;
  private readonly onAutoSubmit: (text: string) => void;
  private readonly onDetect?: (reason: WisprTriggerReason, text: string) => void;
  private readonly now: () => number;

  private lastValue = "";
  private burstLog: BurstEntry[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pendingText: string | null = null;

  constructor(options: WisprDetectorOptions) {
    this._enabled = options.enabled ?? true;
    this.settleMs = options.settleMs ?? WISPR_SETTLE_MS;
    this.burstWindowMs = options.burstWindowMs ?? WISPR_BURST_WINDOW_MS;
    this.minBulkDelta = options.minBulkDelta ?? WISPR_MIN_BULK_DELTA;
    this.minBurstChars = options.minBurstChars ?? WISPR_MIN_BURST_CHARS;
    this.resetOnSubmit = options.resetOnSubmit ?? true;
    this.onAutoSubmit = options.onAutoSubmit;
    this.onDetect = options.onDetect;
    this.now = options.now ?? (() => Date.now());
  }

  get enabled(): boolean {
    return this._enabled;
  }

  set enabled(next: boolean) {
    this.setEnabled(next);
  }

  get pending(): boolean {
    return this.timer !== null;
  }

  setEnabled(next: boolean): void {
    this._enabled = next;
    if (!next) {
      this.burstLog = [];
      this.cancel();
    }
  }

  /** Syncs tracked value without triggering dictation (e.g., after prefill or form clear). */
  sync(value: string): void {
    this.lastValue = value;
    this.burstLog = [];
    this.cancel();
  }

  /** Cancels any pending auto-submit settle timer. */
  cancel(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pendingText = null;
  }

  dispose(): void {
    this.burstLog = [];
    this.cancel();
  }

  /**
   * Inspects an input update and schedules `onAutoSubmit` after `settleMs` (350ms) when
   * bulk dictation is detected. Returns `true` if a dictation burst/injection was scheduled.
   */
  handleInput(sample: WisprInputSample): boolean {
    const now = this.now();
    const value = sample.value;
    const inputType = sample.inputType ?? "";
    const rawDelta = value.length - this.lastValue.length;
    const hasStringData = typeof sample.data === "string" && (inputType === "insertText" || inputType === "");
    const addedChars = hasStringData ? sample.data!.length : Math.max(0, rawDelta);

    this.lastValue = value;

    if (!this._enabled) {
      this.burstLog = [];
      this.cancel();
      return false;
    }

    const isPaste = inputType === "insertFromPaste";
    const isReplacement = inputType === "insertReplacementText";

    if (!isPaste && !isReplacement && (inputType.startsWith("delete") || rawDelta < 0)) {
      this.burstLog = [];
      this.cancel();
      return false;
    }

    let reason: WisprTriggerReason | null = null;
    if (isPaste) {
      reason = "paste";
      this.burstLog = [];
    } else if (isReplacement) {
      reason = "replacement";
      this.burstLog = [];
    } else if (addedChars >= this.minBulkDelta) {
      reason = "bulk-delta";
      this.burstLog = [];
    } else {
      const cutoff = now - this.burstWindowMs;
      this.burstLog = this.burstLog.filter((entry) => entry.at >= cutoff);
      if (addedChars > 0) {
        this.burstLog.push({ at: now, chars: addedChars });
      }
      const burstTotal = this.burstLog.reduce((sum, entry) => sum + entry.chars, 0);
      if (burstTotal >= this.minBurstChars) {
        reason = "rapid-burst";
      }
    }

    if (!reason) {
      // Manual 1-3 char typing during a settle window cancels auto-submit so the user can finish editing.
      if (addedChars > 0) this.cancel();
      return false;
    }

    const trimmed = value.trim();
    if (!trimmed) {
      this.cancel();
      return false;
    }

    this.scheduleSettle(trimmed);
    this.onDetect?.(reason, trimmed);
    return true;
  }

  private scheduleSettle(text: string): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.pendingText = text;
    this.timer = setTimeout(() => {
      this.timer = null;
      const toSubmit = this.pendingText;
      this.pendingText = null;
      this.burstLog = [];
      if (!this._enabled || !toSubmit) return;
      if (this.resetOnSubmit) this.lastValue = "";
      this.onAutoSubmit(toSubmit);
    }, this.settleMs);
  }
}
