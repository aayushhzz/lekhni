// K09 §4. Weekly backup prompt for a device whose browser refused persistent storage. Pure: the caller passes the times.
export const BACKUP_EVERY_MS = 7 * 24 * 60 * 60 * 1000;

/** True when no backup was ever taken, or the last one is a week old or more. */
export function backupDue(lastBackupMs: number | null, nowMs: number): boolean {
  return lastBackupMs === null || nowMs - lastBackupMs >= BACKUP_EVERY_MS;
}
