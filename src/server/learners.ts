import "server-only";
import type { Prisma } from "@prisma/client";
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

/** Rows a learner has on this instructor's lessons and Trails. */
function mine(instructorId: string) {
  // No `as const`: Prisma wants plain arrays for OR.
  const lesson = { ownerId: instructorId };
  return {
    attempts: { lesson },
    posts: { interaction: { lesson } },
    annotations: { lesson },
    trailAttempts: { trail: { ownerId: instructorId } },
    noteVotes: { annotation: { lesson } },
    groupMembers: { lesson },
    gradeSyncs: { resourceLink: { OR: [{ lesson }, { trail: { ownerId: instructorId } }] } },
  } satisfies Record<string, object>;
}

/** Rows a learner has with any other instructor. */
function others(instructorId: string): Prisma.LearnerWhereInput[] {
  const lesson = { ownerId: { not: instructorId } };
  const trail = { ownerId: { not: instructorId } };
  return [
    { attempts: { some: { lesson } } },
    { posts: { some: { interaction: { lesson } } } },
    { annotations: { some: { lesson } } },
    { trailAttempts: { some: { trail } } },
    { noteVotes: { some: { annotation: { lesson } } } },
    { groupMembers: { some: { lesson } } },
    { gradeSyncs: { some: { resourceLink: { OR: [{ lesson }, { trail }] } } } },
  ];
}

/**
 * The learners this instructor may see and delete: anyone with a row on the instructor's own
 * content (an LMS student who opened a link and never started counts), plus learners with no
 * rows anywhere, who would otherwise be out of every instructor's reach.
 */
function reachable(instructorId: string): Prisma.LearnerWhereInput[] {
  const scope = mine(instructorId);
  return [
    { attempts: { some: scope.attempts } },
    { posts: { some: scope.posts } },
    { annotations: { some: scope.annotations } },
    { trailAttempts: { some: scope.trailAttempts } },
    { noteVotes: { some: scope.noteVotes } },
    { groupMembers: { some: scope.groupMembers } },
    { gradeSyncs: { some: scope.gradeSyncs } },
    {
      attempts: { none: {} },
      posts: { none: {} },
      annotations: { none: {} },
      trailAttempts: { none: {} },
      noteVotes: { none: {} },
      groupMembers: { none: {} },
      gradeSyncs: { none: {} },
    },
  ];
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
        { OR: reachable(instructor.id) },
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
  const where = { learnerId };
  // One transaction: the check and the delete see the same rows.
  return db.$transaction(async (tx) => {
    const learner = await tx.learner.findFirst({
      where: { id: learnerId, OR: reachable(instructor.id) },
      select: { id: true },
    });
    if (!learner) return fail("That learner record is no longer here.");
    const elsewhere = await tx.learner.findFirst({
      where: { id: learnerId, OR: others(instructor.id) },
      select: { id: true },
    });
    if (!elsewhere) {
      // Every row that points at the learner goes with it (cascade).
      await tx.learner.delete({ where: { id: learnerId } });
      return { ok: true as const, removed: "record" as const };
    }
    await tx.annotationVote.deleteMany({ where: { ...where, ...scope.noteVotes } });
    await tx.annotation.deleteMany({ where: { ...where, ...scope.annotations } });
    await tx.groupMember.deleteMany({ where: { ...where, ...scope.groupMembers } });
    await tx.discussionPost.deleteMany({ where: { ...where, ...scope.posts } });
    await tx.gradeSync.deleteMany({ where: { ...where, ...scope.gradeSyncs } });
    await tx.attempt.deleteMany({ where: { ...where, ...scope.attempts } });
    await tx.trailAttempt.deleteMany({ where: { ...where, ...scope.trailAttempts } });
    return { ok: true as const, removed: "work" as const };
  });
}
