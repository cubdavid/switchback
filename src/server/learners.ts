import "server-only";
import { db } from "@/lib/db";
import type { Instructor } from "@/server/editor";
import { hit } from "@/server/rate-limit";

// Learner records for the instructor's "Data and backup" page: find a learner by name or email
// and delete their record (FERPA: every learner record is deletable).

type Fail = { ok: false; error: string };
const fail = (error: string): Fail => ({ ok: false, error });

export type LearnerRecord = {
  id: string;
  name: string;
  email: string | null;
  /** Arrived through an LMS (LTI) */
  fromLms: boolean;
  isPreview: boolean;
  createdAt: string;
  attempts: number;
  posts: number;
  notes: number;
  trails: number;
};

/** Work a learner has on this instructor's lessons and Trails. */
function mine(instructorId: string) {
  return {
    attempts: { lesson: { ownerId: instructorId } },
    posts: { interaction: { lesson: { ownerId: instructorId } } },
    annotations: { lesson: { ownerId: instructorId } },
    trailAttempts: { trail: { ownerId: instructorId } },
  } as const;
}

export async function findLearners(
  instructor: Instructor,
  rawQuery: string,
): Promise<{ ok: true; learners: LearnerRecord[]; more: boolean } | Fail> {
  const query = String(rawQuery ?? "")
    .trim()
    .slice(0, 200);
  if (query.length < 2) return fail("Type at least 2 letters of a name or email.");
  const scope = mine(instructor.id);
  const rows = await db.learner.findMany({
    where: {
      AND: [
        {
          OR: [
            { name: { contains: query, mode: "insensitive" } },
            { email: { contains: query, mode: "insensitive" } },
          ],
        },
        {
          OR: [
            { attempts: { some: scope.attempts } },
            { posts: { some: scope.posts } },
            { annotations: { some: scope.annotations } },
            { trailAttempts: { some: scope.trailAttempts } },
          ],
        },
      ],
    },
    orderBy: [{ name: "asc" }, { createdAt: "asc" }],
    take: 51,
    select: {
      id: true,
      name: true,
      email: true,
      ltiUserId: true,
      isPreview: true,
      createdAt: true,
      _count: {
        select: {
          attempts: { where: scope.attempts },
          posts: { where: scope.posts },
          annotations: { where: scope.annotations },
          trailAttempts: { where: scope.trailAttempts },
        },
      },
    },
  });
  return {
    ok: true,
    more: rows.length > 50,
    learners: rows.slice(0, 50).map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      fromLms: row.ltiUserId !== null,
      isPreview: row.isPreview,
      createdAt: row.createdAt.toISOString(),
      attempts: row._count.attempts,
      posts: row._count.posts,
      notes: row._count.annotations,
      trails: row._count.trailAttempts,
    })),
  };
}

/**
 * Deletes one learner's record: answers, scores, posts, notes, votes, group places and Trail
 * progress. When the learner also has work with another instructor, only the work on this
 * instructor's lessons and Trails goes and the learner row stays. Scores already sent to an LMS
 * stay in the LMS.
 */
export async function deleteLearner(
  instructor: Instructor,
  learnerId: string,
): Promise<{ ok: true; removed: "record" | "work" } | Fail> {
  const limited = await hit("deleteLearner", instructor.id);
  if (!limited.ok) return limited;
  const scope = mine(instructor.id);
  const learner = await db.learner.findFirst({
    where: {
      id: learnerId,
      OR: [
        { attempts: { some: scope.attempts } },
        { posts: { some: scope.posts } },
        { annotations: { some: scope.annotations } },
        { trailAttempts: { some: scope.trailAttempts } },
      ],
    },
    select: { id: true },
  });
  if (!learner) return fail("That learner record is no longer here.");

  const elsewhere = await db.learner.findFirst({
    where: {
      id: learner.id,
      OR: [
        { attempts: { some: { lesson: { ownerId: { not: instructor.id } } } } },
        { posts: { some: { interaction: { lesson: { ownerId: { not: instructor.id } } } } } },
        { annotations: { some: { lesson: { ownerId: { not: instructor.id } } } } },
        { trailAttempts: { some: { trail: { ownerId: { not: instructor.id } } } } },
      ],
    },
    select: { id: true },
  });
  if (!elsewhere) {
    // Every row that points at the learner goes with it (cascade).
    await db.learner.delete({ where: { id: learner.id } });
    return { ok: true, removed: "record" };
  }
  const where = { learnerId: learner.id };
  await db.$transaction([
    db.annotationVote.deleteMany({ where: { ...where, annotation: scope.annotations } }),
    db.annotation.deleteMany({ where: { ...where, ...scope.annotations } }),
    db.groupMember.deleteMany({ where: { ...where, lesson: { ownerId: instructor.id } } }),
    db.discussionPost.deleteMany({ where: { ...where, ...scope.posts } }),
    db.gradeSync.deleteMany({
      where: {
        ...where,
        resourceLink: {
          OR: [{ lesson: { ownerId: instructor.id } }, { trail: { ownerId: instructor.id } }],
        },
      },
    }),
    db.attempt.deleteMany({ where: { ...where, ...scope.attempts } }),
    db.trailAttempt.deleteMany({ where: { ...where, ...scope.trailAttempts } }),
  ]);
  return { ok: true, removed: "work" };
}
