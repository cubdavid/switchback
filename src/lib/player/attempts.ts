import type { InteractionTypeName } from "@/lib/interactions/schema";
import { AUTO_GRADED } from "./grading";

/** How many more submissions are allowed. null means unlimited. */
export function attemptsLeft(tries: number, maxAttempts: number | null): number | null {
  return maxAttempts === null ? null : Math.max(0, maxAttempts - tries);
}

/**
 * Attempt limits apply to auto-graded types only. Every other type takes one submission.
 */
export function canSubmit(type: InteractionTypeName, tries: number, maxAttempts: number | null): boolean {
  if (!AUTO_GRADED.includes(type)) return tries === 0;
  const left = attemptsLeft(tries, maxAttempts);
  return left === null || left > 0;
}

export type ResponseState = "correct" | "partial" | "incorrect" | "pending" | "done";

/** The result of one graded submission, from the share of the points earned. */
export function outcomeOf(fraction: number): ResponseState {
  if (fraction >= 1) return "correct";
  return fraction > 0 ? "partial" : "incorrect";
}

/** Status shown to the learner, from the best score so far. */
export function responseState(
  type: InteractionTypeName,
  bestScore: number | null,
  points: number,
): ResponseState {
  if (type === "FREE_RESPONSE") return "pending";
  if (!AUTO_GRADED.includes(type) || bestScore === null) return "done";
  // With no points at stake a stored score cannot tell right from wrong.
  if (points === 0) return "done";
  if (bestScore >= points) return "correct";
  return bestScore > 0 ? "partial" : "incorrect";
}

/** A learner may try again when the best score is short of full credit and attempts remain. */
export function canRetry(
  type: InteractionTypeName,
  tries: number,
  maxAttempts: number | null,
  bestScore: number | null,
  points: number,
): boolean {
  if (!AUTO_GRADED.includes(type) || tries === 0) return false;
  if (bestScore !== null && bestScore >= points) return false;
  return canSubmit(type, tries, maxAttempts);
}

/** The best score across tries is the one kept. */
export function bestScore(previous: number | null, latest: number): number {
  return previous === null ? latest : Math.max(previous, latest);
}
