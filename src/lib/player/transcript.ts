import type { Cue } from "@/lib/captions";
import type { SkipSegment } from "./engine";

// Captions and the searchable transcript on the learner page. Framework-free and unit tested.
// Captions show in their own line under the video, never on top of the player.

/** One caption language of a lesson: its cues for each video part, keyed by clip position. */
export type TranscriptTrack = {
  language: string;
  label: string;
  clips: Record<number, Cue[]>;
};

type Bounds = { startSec: number; endSec: number | null; skipSegments: SkipSegment[] };

/** The cues learners hear: inside the trim and outside every skipped segment. */
export function playableCues(cues: Cue[], clip: Bounds): Cue[] {
  const end = clip.endSec ?? Number.POSITIVE_INFINITY;
  return cues.filter(
    (c) =>
      c.endSec > clip.startSec &&
      c.startSec < end &&
      !clip.skipSegments.some((s) => c.startSec >= s.startSec && c.startSec < s.endSec),
  );
}

/**
 * Index of the cue to show at a time, or -1 between cues. Cues are sorted by start time.
 * When two cues overlap, the later one wins.
 */
export function activeCueIndex(cues: Cue[], timeSec: number): number {
  let lo = 0;
  let hi = cues.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].startSec <= timeSec) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  // The latest cue has ended: an earlier, longer cue might still be on screen.
  for (let i = found; i >= 0 && i > found - 5; i--) {
    if (timeSec < cues[i].endSec) return i;
  }
  return -1;
}

/** The cue to mark in the transcript: the one being spoken, or the last one spoken. */
export function currentCueIndex(cues: Cue[], timeSec: number): number {
  let lo = 0;
  let hi = cues.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].startSec <= timeSec) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** Lower case with accents removed, one character out for each character in. */
function fold(source: string): string {
  let out = "";
  for (const ch of source) {
    const base = ch
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace("ς", "σ");
    // Keep the length equal to the source, so match positions line up.
    out += base.length === ch.length ? base : ch;
  }
  return out;
}

export type TextPart = { text: string; hit: boolean };

/** Splits text around every match of the query, for highlighting. */
export function highlight(source: string, query: string): TextPart[] {
  const needle = fold(query.trim().normalize("NFC"));
  if (!needle) return [{ text: source, hit: false }];
  // Composed form first, so a letter and its accent are one character on both sides.
  const text = source.normalize("NFC");
  const hay = fold(text);
  const parts: TextPart[] = [];
  let from = 0;
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, from)) {
    if (at > from) parts.push({ text: text.slice(from, at), hit: false });
    parts.push({ text: text.slice(at, at + needle.length), hit: true });
    from = at + needle.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), hit: false });
  return parts;
}

/** Indexes of the cues that hold the query. An empty query matches nothing. */
export function searchCues(cues: Cue[], query: string): number[] {
  const needle = fold(query.trim().normalize("NFC"));
  if (!needle) return [];
  const hits: number[] = [];
  cues.forEach((cue, i) => {
    if (fold(cue.text.normalize("NFC")).includes(needle)) hits.push(i);
  });
  return hits;
}

/** 75 as "1:15", 3675 as "1:01:15". */
export function cueClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** The same time in words for screen readers: "1 minute 15 seconds". */
export function spokenClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  return [h ? unit(h, "hour") : "", h || m ? unit(m, "minute") : "", unit(sec, "second")]
    .filter(Boolean)
    .join(" ");
}

/** Groups caption tracks by language across the video parts of a lesson. */
export function groupTracks(
  rows: { clipPosition: number; language: string; label: string; cues: Cue[] }[],
): TranscriptTrack[] {
  const byLanguage = new Map<string, TranscriptTrack>();
  for (const row of rows) {
    const key = row.language.toLowerCase();
    const track = byLanguage.get(key) ?? { language: row.language, label: row.label, clips: {} };
    // A second file in the same language for the same part is ignored.
    track.clips[row.clipPosition] ??= row.cues;
    byLanguage.set(key, track);
  }
  return [...byLanguage.values()];
}
