import "server-only";
import { db } from "@/lib/db";
import type { Instructor } from "@/server/editor";

// A full copy of one instructor's data as a single JSON file: lessons, Trails, learners, answers,
// scores, discussion posts and class notes. The instructor downloads it and decides where it
// lives. Secrets are never included: no Canvas token, no LTI keys, no sign-in sessions.

export const BACKUP_VERSION = 1;

export async function buildBackup(instructor: Instructor) {
  const [folders, lessons, trails] = await Promise.all([
    db.folder.findMany({ where: { ownerId: instructor.id }, orderBy: { createdAt: "asc" } }),
    db.lesson.findMany({
      where: { ownerId: instructor.id },
      orderBy: { createdAt: "asc" },
      include: {
        clips: { orderBy: { position: "asc" }, include: { captionTracks: true } },
        interactions: {
          orderBy: [{ timeSec: "asc" }, { position: "asc" }],
          include: { posts: { orderBy: { createdAt: "asc" } } },
        },
        attempts: { orderBy: { startedAt: "asc" }, include: { responses: true } },
        annotations: { orderBy: { createdAt: "asc" }, include: { votes: true } },
        groups: { orderBy: { position: "asc" } },
        groupMembers: true,
      },
    }),
    db.trail.findMany({
      where: { ownerId: instructor.id },
      orderBy: { createdAt: "asc" },
      include: { legs: { orderBy: { position: "asc" } }, attempts: { orderBy: { startedAt: "asc" } } },
    }),
  ]);

  // Every learner who shows up anywhere above, once.
  const learnerIds = new Set<string>();
  for (const lesson of lessons) {
    for (const attempt of lesson.attempts) learnerIds.add(attempt.learnerId);
    for (const note of lesson.annotations) {
      if (note.learnerId) learnerIds.add(note.learnerId);
      for (const vote of note.votes) learnerIds.add(vote.learnerId);
    }
    for (const member of lesson.groupMembers) learnerIds.add(member.learnerId);
    for (const interaction of lesson.interactions) {
      for (const post of interaction.posts) if (post.learnerId) learnerIds.add(post.learnerId);
    }
  }
  for (const trail of trails) for (const attempt of trail.attempts) learnerIds.add(attempt.learnerId);
  const learners = await db.learner.findMany({
    where: { id: { in: [...learnerIds] } },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, email: true, ltiUserId: true, isPreview: true, createdAt: true },
  });

  return {
    app: "Switchback",
    backupVersion: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    instructor: { email: instructor.email, name: instructor.name },
    note: "Holds student names, emails, answers and scores. Store it where your school allows student records. Secrets (Canvas token, LTI keys) are left out.",
    counts: {
      lessons: lessons.length,
      trails: trails.length,
      learners: learners.length,
      attempts: lessons.reduce((sum, l) => sum + l.attempts.length, 0),
    },
    folders,
    // The colleague copy link is a credential, so it stays out.
    lessons: lessons.map((lesson) => ({ ...lesson, copyToken: undefined })),
    trails,
    learners,
  };
}

/** "switchback-backup-2026-12-12.json" */
export function backupFileName(now = new Date()): string {
  return `switchback-backup-${now.toISOString().slice(0, 10)}.json`;
}
