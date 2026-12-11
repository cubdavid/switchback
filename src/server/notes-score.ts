import "server-only";
import { db } from "@/lib/db";
import { parseLessonSettings, type LessonSettings } from "@/lib/lesson/settings";
import {
  notesScored,
  participationScore,
  type Participation,
  type ParticipationScore,
} from "@/lib/notes/notes";

// Participation points for class notes. Every place that totals a lesson score asks here, so
// the gradebook, Canvas, LTI, SCORM and Trails all agree.

/** Visible notes and replies per learner on one lesson. Hidden notes do not count. */
export async function participationCounts(
  lessonId: string,
  learnerIds?: string[],
): Promise<Map<string, Participation>> {
  const rows = await db.annotation.findMany({
    where: {
      lessonId,
      hidden: false,
      learnerId: learnerIds ? { in: learnerIds } : { not: null },
      // A reply under a hidden note is out of sight, so it does not count.
      OR: [{ parentId: null }, { parent: { hidden: false } }],
    },
    select: { learnerId: true, reply: true },
  });
  const counts = new Map<string, Participation>();
  for (const row of rows) {
    if (!row.learnerId) continue;
    const mine = counts.get(row.learnerId) ?? { notes: 0, replies: 0 };
    if (row.reply) mine.replies += 1;
    else mine.notes += 1;
    counts.set(row.learnerId, mine);
  }
  return counts;
}

export type Scorer = (learnerId: string) => ParticipationScore;
const NONE: ParticipationScore = { score: 0, maxScore: 0, met: false };

/** A function that gives each learner's participation points on a lesson. Cheap when notes carry no points. */
export async function participationScorer(
  lesson: { id: string; settings: unknown },
  learnerIds?: string[],
): Promise<Scorer> {
  const settings: LessonSettings = parseLessonSettings(lesson.settings);
  if (!notesScored(settings)) return () => NONE;
  const counts = await participationCounts(lesson.id, learnerIds);
  return (learnerId) => participationScore(settings, counts.get(learnerId));
}
