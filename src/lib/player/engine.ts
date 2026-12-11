// Playback rules, free of any video library so they can be unit tested.
// The player calls `step` a few times a second with the current time and applies the result.

export type SkipSegment = { startSec: number; endSec: number };

export type EngineClip = {
  /** Trim start, in seconds of the source video */
  startSec: number;
  /** Trim end. null plays to the end of the video. */
  endSec: number | null;
  skipSegments: SkipSegment[];
};

export type EngineInteraction = { id: string; timeSec: number; position: number; needsResponse: boolean };

export type EngineState = {
  /** Time seen on the previous step */
  prev: number;
  /** Furthest point reached by watching (or by an allowed jump) */
  furthest: number;
};

export type EngineAction =
  | { type: "seek"; to: number }
  /** Pause at `at` and show these interactions in order */
  | { type: "open"; at: number; ids: string[] }
  | { type: "clipEnded" };

/** A forward move larger than this between two steps counts as a seek, not as watching. */
export const NATURAL_STEP_MAX = 2;
/** Slack before a forward seek is treated as skipping ahead. */
export const SKIP_TOLERANCE = 2;

/** Sorts, clamps to the trimmed range and merges overlapping skip segments. */
export function normalizeSkips(clip: EngineClip): SkipSegment[] {
  const end = clip.endSec ?? Number.POSITIVE_INFINITY;
  const sorted = clip.skipSegments
    .map((s) => ({ startSec: Math.max(s.startSec, clip.startSec), endSec: Math.min(s.endSec, end) }))
    .filter((s) => s.endSec > s.startSec)
    .sort((a, b) => a.startSec - b.startSec);
  const merged: SkipSegment[] = [];
  for (const s of sorted) {
    const last = merged[merged.length - 1];
    if (last && s.startSec <= last.endSec) last.endSec = Math.max(last.endSec, s.endSec);
    else merged.push({ ...s });
  }
  return merged;
}

/**
 * Where an interaction fires. A time outside the trimmed range moves to the nearest edge and
 * a time inside a skipped segment moves to the start of that segment, so every interaction
 * that counts toward the score is reachable by watching.
 */
export function effectiveTime(clip: EngineClip, timeSec: number): number {
  let t = Math.max(timeSec, clip.startSec);
  if (clip.endSec !== null) t = Math.min(t, clip.endSec);
  const end = clip.endSec;
  // A segment that runs to the trimmed end also swallows an interaction placed on the end.
  const skip = normalizeSkips(clip).find(
    (s) => t > s.startSec && (t < s.endSec || (end !== null && s.endSec >= end)),
  );
  return skip ? skip.startSec : t;
}

/**
 * Interactions still waiting past the last point seen, in order. The player opens these when
 * the video reports its natural end, before the clip is finished.
 */
export function remainingAtEnd(
  state: EngineState,
  clip: EngineClip,
  interactions: EngineInteraction[],
): string[] {
  return interactions
    .filter((i) => i.needsResponse && effectiveTime(clip, i.timeSec) > state.prev)
    .sort(
      (a, b) => effectiveTime(clip, a.timeSec) - effectiveTime(clip, b.timeSec) || a.position - b.position,
    )
    .map((i) => i.id);
}

/** State for a clip that starts (or resumes) at `position`. */
export function initialState(clip: EngineClip, position?: number, furthest?: number): EngineState {
  const start = Math.max(clip.startSec, position ?? clip.startSec);
  // Slightly before the start, so an interaction placed exactly at the start still fires.
  return { prev: start - 0.3, furthest: Math.max(start, furthest ?? start) };
}

/** Call after the app itself moves the playhead (a jump). The landing point counts as reached. */
export function afterJump(state: EngineState, target: number): EngineState {
  return { prev: target - 0.01, furthest: Math.max(state.furthest, target) };
}

export function step(
  state: EngineState,
  cur: number,
  clip: EngineClip,
  interactions: EngineInteraction[],
  /**
   * `maxStep` is the largest forward move that still counts as watching. The player raises it
   * when its timer was slowed (a background tab) or the speed is above 1x.
   */
  options: { allowSkipAhead: boolean; maxStep?: number },
): { state: EngineState; actions: EngineAction[] } {
  // Before the trimmed start: move to the start.
  if (cur < clip.startSec - 0.25) {
    return {
      state: { ...state, prev: clip.startSec - 0.01 },
      actions: [{ type: "seek", to: clip.startSec }],
    };
  }

  // Best-effort skip blocking: a forward seek past the furthest point watched is sent back.
  const maxStep = Math.max(NATURAL_STEP_MAX, options.maxStep ?? 0);
  if (!options.allowSkipAhead && cur > state.furthest + Math.max(SKIP_TOLERANCE, maxStep)) {
    return { state: { ...state, prev: state.furthest }, actions: [{ type: "seek", to: state.furthest }] };
  }

  const delta = cur - state.prev;
  const natural = delta > 0 && delta <= maxStep;
  const atEnd = clip.endSec !== null && cur >= clip.endSec - 0.05;

  // Interactions the playhead crossed while playing. Seeks do not trigger interactions, with one
  // exception: when skipping ahead is off, a seek that lands a little past the furthest point
  // watched (inside the tolerance above) still opens the questions it passed.
  const crossedFrom = natural
    ? state.prev
    : !options.allowSkipAhead && cur > state.furthest
      ? state.furthest
      : null;
  if (crossedFrom !== null) {
    // At the trimmed end, an interaction placed on the end itself still fires before the clip ends.
    const upTo = atEnd && clip.endSec !== null ? Math.max(cur, clip.endSec) : cur;
    const crossed = interactions
      .map((i) => ({ ...i, timeSec: effectiveTime(clip, i.timeSec) }))
      .filter((i) => i.needsResponse && i.timeSec > crossedFrom && i.timeSec <= upTo)
      .sort((a, b) => a.timeSec - b.timeSec || a.position - b.position);
    if (crossed.length > 0) {
      const at = crossed[0].timeSec;
      const ids = crossed.filter((i) => i.timeSec === at).map((i) => i.id);
      return {
        state: { prev: at, furthest: Math.max(state.furthest, at) },
        actions: [{ type: "open", at, ids }],
      };
    }
  }

  // Inside a skip segment: move to its end.
  const skip = normalizeSkips(clip).find((s) => cur >= s.startSec && cur < s.endSec);
  if (skip) {
    const next = { prev: skip.endSec - 0.01, furthest: Math.max(state.furthest, skip.endSec) };
    if (clip.endSec !== null && skip.endSec >= clip.endSec)
      return { state: next, actions: [{ type: "clipEnded" }] };
    return { state: next, actions: [{ type: "seek", to: skip.endSec }] };
  }

  const next = { prev: cur, furthest: Math.max(state.furthest, cur) };
  if (atEnd) return { state: next, actions: [{ type: "clipEnded" }] };
  return { state: next, actions: [] };
}
