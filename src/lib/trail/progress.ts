import { roundScore } from "@/lib/player/grading";
import type { LegTypeName } from "./schema";

// How far one learner is through a Trail, and the one combined score. Framework-free.

/** One learner's work on one section. */
export type LegWork = {
  started: boolean;
  done: boolean;
  score: number;
  /** Free responses answered and not yet graded */
  ungraded: number;
};

export type LegInput = {
  id: string;
  title: string;
  type: LegTypeName;
  /** false means practice: the points stay out of the combined score */
  counts: boolean;
  /** false when the section's lesson is missing or not published */
  available: boolean;
  /** Points possible in this section. Text pages carry none. */
  maxScore: number;
};

export type LegState = "unavailable" | "locked" | "not_started" | "in_progress" | "done";

export type LegStatus = LegInput & LegWork & { state: LegState };

export type TrailSummary = {
  legs: LegStatus[];
  /** Points earned in sections that count */
  score: number;
  /** Points possible in sections that count */
  maxScore: number;
  ungraded: number;
  doneCount: number;
  /** Sections a learner can finish (unavailable ones are left out) */
  totalCount: number;
  complete: boolean;
  /** The first open section that is not finished, or null when all are done */
  nextLegId: string | null;
};

const NONE: LegWork = { started: false, done: false, score: 0, ungraded: 0 };

/**
 * Combines the sections into one summary. The score is a sum of points: earned points across
 * the sections that count, out of the points possible in those sections. With `inOrder` a
 * section stays locked until every section before it is done. An unavailable section never
 * blocks the ones after it.
 */
export function trailSummary(
  legs: LegInput[],
  work: Record<string, LegWork | undefined>,
  inOrder: boolean,
): TrailSummary {
  let blocked = false;
  let score = 0;
  let maxScore = 0;
  let ungraded = 0;
  let doneCount = 0;
  let totalCount = 0;
  let nextLegId: string | null = null;
  const out: LegStatus[] = legs.map((leg) => {
    const mine = leg.available ? (work[leg.id] ?? NONE) : NONE;
    let state: LegState;
    if (!leg.available) state = "unavailable";
    else if (mine.done) state = "done";
    else if (inOrder && blocked) state = "locked";
    else state = mine.started ? "in_progress" : "not_started";
    if (leg.available) {
      totalCount++;
      if (mine.done) doneCount++;
      else blocked = true;
      if (leg.counts) {
        score += mine.score;
        maxScore += leg.maxScore;
        ungraded += mine.ungraded;
      }
      if (nextLegId === null && (state === "not_started" || state === "in_progress")) nextLegId = leg.id;
    }
    return { ...leg, ...mine, state };
  });
  return {
    legs: out,
    score: roundScore(score),
    maxScore: roundScore(maxScore),
    ungraded,
    doneCount,
    totalCount,
    complete: totalCount > 0 && doneCount === totalCount,
    nextLegId,
  };
}

/**
 * Is the lesson behind a section ready for learners? One rule for the learner page and the
 * instructor's grades: a video lesson must be published, a question set must hold a question.
 */
export function lessonAvailable(
  legType: LegTypeName,
  lesson: { kind: "VIDEO" | "QUESTIONS"; status: "DRAFT" | "PUBLISHED"; questionCount: number } | null,
  viewerIsOwner = false,
): boolean {
  if (!lesson) return false;
  if (legType === "VIDEO_LESSON") {
    return lesson.kind === "VIDEO" && (lesson.status === "PUBLISHED" || viewerIsOwner);
  }
  return lesson.kind === "QUESTIONS" && lesson.questionCount > 0;
}

/** May the learner open this section now? */
export function canOpen(status: LegStatus): boolean {
  return status.state !== "locked" && status.state !== "unavailable";
}

/** Short status words for the section list. */
export function legStateText(status: LegStatus): string {
  switch (status.state) {
    case "unavailable":
      return "Not available";
    case "locked":
      return "Locked";
    case "done":
      return "Done";
    case "in_progress":
      return "In progress";
    default:
      return "Not started";
  }
}
