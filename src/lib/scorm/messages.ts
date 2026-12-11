// Shared by the SCORM launcher (inside the package) and the Switchback page it frames.
// Safe for the browser: no server-only imports here.

/** Message names shared by the launcher and the Switchback page inside it. */
export const SCORM_MESSAGES = {
  ready: "switchback:ready",
  learner: "switchback:learner",
  score: "switchback:score",
} as const;

export type ScormScore = { complete: boolean; score: number; maxScore: number };

/** The 0 to 100 number SCORM 1.2 expects. An activity with no points counts as 100 once done. */
export function scormPercent(report: ScormScore): number {
  if (report.maxScore <= 0) return 100;
  return Math.min(100, Math.max(0, Math.round((report.score / report.maxScore) * 1000) / 10));
}
