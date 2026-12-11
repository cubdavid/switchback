import "server-only";
import { db } from "@/lib/db";
import type { ScormScore } from "@/lib/scorm/messages";
import { getPlayableLesson } from "./play";
import { getPlayableTrail, hasJoined, trailView } from "./trail-play";

// What a SCORM package reports to the LMS for one learner. The score of record matches the
// gradebook: the newest finished attempt at a lesson, or the combined score of a finished Trail.
// A score goes out once the work is finished, even while free responses wait on a grade. The
// graded score goes out the next time the learner opens the activity.

type Learner = { id: string };
const NOTHING: ScormScore = { complete: false, score: 0, maxScore: 0 };

export async function scormScore(
  kind: "lesson" | "trail",
  slug: string,
  learner: Learner,
): Promise<ScormScore> {
  if (kind === "lesson") {
    const lesson = await getPlayableLesson(slug);
    if (!lesson || lesson.kind !== "VIDEO") return NOTHING;
    const attempt = await db.attempt.findFirst({
      where: { lessonId: lesson.id, learnerId: learner.id, resourceLinkId: null, status: "COMPLETED" },
      orderBy: { number: "desc" },
      select: { score: true, maxScore: true },
    });
    return attempt ? { complete: true, score: attempt.score ?? 0, maxScore: attempt.maxScore ?? 0 } : NOTHING;
  }
  const trail = await getPlayableTrail(slug);
  if (!trail || !(await hasJoined(trail, learner))) return NOTHING;
  const { summary } = await trailView(trail, learner);
  return summary.complete ? { complete: true, score: summary.score, maxScore: summary.maxScore } : NOTHING;
}
