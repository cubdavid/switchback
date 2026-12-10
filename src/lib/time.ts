/** Formats seconds as m:ss or h:mm:ss. */
export function formatTimestamp(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/**
 * Reads a time typed by a person: "90", "1:30", "1:02:03" or "1:30.5". Returns seconds, or null
 * when the text is not a time.
 */
export function parseTimestamp(text: string): number | null {
  const parts = text.trim().split(":");
  if (parts.length === 0 || parts.length > 3) return null;
  if (!parts.every((p, i) => (i === parts.length - 1 ? /^\d+(\.\d+)?$/ : /^\d+$/).test(p))) return null;
  const nums = parts.map(Number);
  if (parts.length > 1 && nums.slice(1).some((n) => n >= 60)) return null;
  return nums.reduce((total, n) => total * 60 + n, 0);
}

/** Like formatTimestamp, keeping tenths of a second when there are any ("1:30.5"). */
export function formatPreciseTimestamp(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const tenths = Math.round((safe % 1) * 10);
  const whole = tenths === 10 ? Math.floor(safe) + 1 : Math.floor(safe);
  const base = formatTimestamp(whole);
  return tenths > 0 && tenths < 10 ? `${base}.${tenths}` : base;
}
