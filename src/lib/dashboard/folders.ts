// Which folders are closed on the dashboard. Kept in the browser (it is a view preference, not
// data), so it holds folder IDs only. Framework-free and unit tested.

export const CLOSED_KEY = "sb_folders_closed";
/** The ID used for the "Not in a folder" group. */
export const LOOSE = "none";

/** Reads the stored list. Anything unexpected reads as "nothing is closed". */
export function parseClosed(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((id): id is string => typeof id === "string" && id.length <= 100).slice(0, 200);
  } catch {
    return [];
  }
}

export function toggleClosed(closed: string[], id: string): string[] {
  return closed.includes(id) ? closed.filter((c) => c !== id) : [...closed, id];
}

/** Closes every group, or opens every group when all are closed already. */
export function toggleAll(closed: string[], ids: string[]): string[] {
  return ids.every((id) => closed.includes(id)) ? [] : [...ids];
}

/** Drops IDs of folders that no longer exist, so the stored list never grows without end. */
export function pruneClosed(closed: string[], ids: string[]): string[] {
  return closed.filter((id) => ids.includes(id));
}
