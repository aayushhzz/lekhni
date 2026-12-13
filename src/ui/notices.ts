// K17 §3.2. One notice queue for the page: a few lines at most, info lines fade, error lines stay until dismissed.
// Pure: the caller passes the time and schedules the fade.
export type NoticeType = "info" | "warn" | "error";

export interface Notice {
  id: number;
  type: NoticeType;
  text: string;
  atMs: number;
}

export const INFO_FADE_MS = 5000;
export const MAX_NOTICES = 3;

export class NoticeQueue {
  private items: Notice[] = [];
  private seq = 0;

  /** Adds a line and returns its id. The oldest line falls off when the queue is full. */
  push(text: string, type: NoticeType = "info", atMs = 0): number {
    const id = ++this.seq;
    this.items = [...this.items, { id, type, text, atMs }].slice(-MAX_NOTICES);
    return id;
  }

  /** Removes one line. Returns false when it was already gone. */
  dismiss(id: number): boolean {
    const before = this.items.length;
    this.items = this.items.filter((n) => n.id !== id);
    return this.items.length !== before;
  }

  /** Drops info lines older than the fade time. Errors and warnings are never dropped here. */
  expire(nowMs: number): void {
    this.items = this.items.filter((n) => n.type !== "info" || nowMs - n.atMs < INFO_FADE_MS);
  }

  list(): Notice[] { return this.items.slice(); }

  latest(): Notice | null { return this.items.length > 0 ? this.items[this.items.length - 1] : null; }

  clear(): void { this.items = []; }
}
