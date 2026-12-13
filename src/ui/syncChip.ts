// K17 §3.3. The header chip: "Phone par saved" / "Sync ho raha hai" / "Offline — N baaki". Never "backed up" before an ack.
import type { SyncState } from "../sync/engine";
import { label } from "./labels";
import type { Lang } from "../engine/types";

/** Pure: the chip text for a sync state. Nothing is "saved to the cloud" in the wording until the sync reports nothing pending. */
export function syncChipText(lang: Lang, raw: Pick<SyncState, "status" | "pending">, errorText: string): string {
  if (raw.pending === 0) return label(lang, "chip_saved");
  if (raw.status === "error") return errorText;
  if (raw.status === "offline") return label(lang, "chip_offline").replace("{n}", String(raw.pending));
  return label(lang, "chip_syncing");
}
