import "server-only";
import type { Prisma } from "@prisma/client";
import { currentInstructor } from "@/auth";
import { db } from "@/lib/db";
import { attemptTotals } from "@/lib/gradebook/summary";
import { parseLessonSettings } from "@/lib/lesson/settings";
import { notesScored } from "@/lib/notes/notes";
import { participationScorer } from "@/server/notes-score";
import { roundScore } from "@/lib/player/grading";
import { canOpen, type LegInput, lessonAvailable, type LegWork, trailSummary } from "@/lib/trail/progress";
import { parseTrailProgress, parseTrailSettings } from "@/lib/trail/schema";
import type { TrailView } from "@/lib/trail/types";

// Server side of the Trail a learner walks through. Lessons inside a Trail are played by
// src/server/play.ts. This module knows the order, the locks and the combined score.

const trailInclude = {
  legs: {
    orderBy: { position: "asc" },
    include: {
      lesson: {
        select: {
          id: true,
          kind: true,
          status: true,
          archivedAt: true,
          settings: true,
          interactions: { where: { archivedAt: null }, select: { id: true, type: true, points: true } },
        },
      },
    },
  },
} satisfies Prisma.TrailInclude;

export type PlayableTrail = Prisma.TrailGetPayload<{ include: typeof trailInclude }> & {
  /** The signed-in instructor who owns the Trail is looking at it */
  viewerIsOwner: boolean;
};
type Learner = { id: string };

/** A published Trail, or a draft when the signed-in instructor owns it. */
export async function getPlayableTrail(slug: string): Promise<PlayableTrail | null> {
  const trail = await db.trail.findUnique({ where: { shareSlug: slug }, include: trailInclude });
  if (!trail) return null;
  const instructor = await currentInstructor();
  const viewerIsOwner = instructor?.id === trail.ownerId;
  if (trail.status !== "PUBLISHED" && !viewerIsOwner) return null;
  return { ...trail, viewerIsOwner };
}

/** A published Trail as every learner sees it, whoever is signed in. Used for LMS scores. */
export async function getPublishedTrailById(id: string): Promise<PlayableTrail | null> {
  const trail = await db.trail.findUnique({ where: { id }, include: trailInclude });
  return trail && trail.status === "PUBLISHED" ? { ...trail, viewerIsOwner: false } : null;
}

/** Points a lesson's class notes add to its total. */
function notesMax(settings: unknown): number {
  const parsed = parseLessonSettings(settings);
  return notesScored(parsed) ? parsed.notesPoints : 0;
}

function legInputs(trail: PlayableTrail): LegInput[] {
  return trail.legs.map((leg) => {
    const base = { id: leg.id, title: leg.title, type: leg.type, counts: leg.counts };
    if (leg.type === "TEXT_PAGE") return { ...base, available: true, maxScore: 0 };
    const lesson = leg.lesson && !leg.lesson.archivedAt ? leg.lesson : null;
    const available = lessonAvailable(
      leg.type,
      lesson && { kind: lesson.kind, status: lesson.status, questionCount: lesson.interactions.length },
      trail.viewerIsOwner,
    );
    return {
      ...base,
      available,
      maxScore: lesson
        ? roundScore(lesson.interactions.reduce((sum, i) => sum + i.points, 0) + notesMax(lesson.settings))
        : 0,
    };
  });
}

async function findTrailAttempt(trailId: string, learnerId: string) {
  return db.trailAttempt.findFirst({
    where: { trailId, learnerId, resourceLinkId: null },
    orderBy: { startedAt: "asc" },
  });
}

/** Has this learner started the Trail (joined its roster)? */
export async function hasJoined(trail: PlayableTrail, learner: Learner): Promise<boolean> {
  return (await findTrailAttempt(trail.id, learner.id)) !== null;
}

/** The learner's Trail record, created on first use. A lock keeps it to one per learner. */
export async function ensureTrailAttempt(trail: PlayableTrail, learner: Learner) {
  const existing = await findTrailAttempt(trail.id, learner.id);
  if (existing) return existing;
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`trail:${trail.id}:${learner.id}`}))`;
    const again = await tx.trailAttempt.findFirst({
      where: { trailId: trail.id, learnerId: learner.id, resourceLinkId: null },
    });
    return again ?? tx.trailAttempt.create({ data: { trailId: trail.id, learnerId: learner.id } });
  });
}

/** One learner's work per section: text pages from the Trail record, the rest from lesson attempts. */
async function learnerWork(trail: PlayableTrail, learner: Learner): Promise<Record<string, LegWork>> {
  const record = await findTrailAttempt(trail.id, learner.id);
  const progress = parseTrailProgress(record?.progress);
  const lessonIds = trail.legs.flatMap((leg) => (leg.lesson ? [leg.lesson.id] : []));
  const attempts = lessonIds.length
    ? await db.attempt.findMany({
        where: { learnerId: learner.id, lessonId: { in: lessonIds }, resourceLinkId: null },
        orderBy: { number: "asc" },
        select: {
          lessonId: true,
          status: true,
          responses: { select: { interactionId: true, autoScore: true, manualScore: true } },
        },
      })
    : [];
  const work: Record<string, LegWork> = {};
  for (const leg of trail.legs) {
    if (leg.type === "TEXT_PAGE") {
      if (progress[leg.id]?.done) work[leg.id] = { started: true, done: true, score: 0, ungraded: 0 };
      continue;
    }
    if (!leg.lesson) continue;
    const mine = attempts.filter((a) => a.lessonId === leg.lesson!.id);
    if (mine.length === 0) continue;
    // The grade of record: the newest completed attempt, else the one in progress.
    const completed = mine.filter((a) => a.status === "COMPLETED");
    const counted = completed[completed.length - 1] ?? mine[mine.length - 1];
    const notes = (await participationScorer(leg.lesson, [learner.id]))(learner.id);
    const totals = attemptTotals(leg.lesson.interactions, counted.responses, notes);
    work[leg.id] = {
      started: true,
      done: completed.length > 0,
      score: totals.score,
      ungraded: totals.ungraded,
    };
  }
  return work;
}

export async function trailView(trail: PlayableTrail, learner: Learner | null): Promise<TrailView> {
  const settings = parseTrailSettings(trail.settings);
  const work = learner ? await learnerWork(trail, learner) : {};
  return {
    slug: trail.shareSlug,
    title: trail.title,
    description: trail.description,
    inOrder: settings.inOrder,
    summary: trailSummary(legInputs(trail), work, settings.inOrder),
  };
}

/** Marks a text page as read. Refused while the page is locked. */
export async function markTextDone(
  trail: PlayableTrail,
  learner: Learner,
  legId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const leg = trail.legs.find((l) => l.id === legId && l.type === "TEXT_PAGE");
  if (!leg) return { ok: false, error: "This page is no longer part of the Trail." };
  const view = await trailView(trail, learner);
  const status = view.summary.legs.find((l) => l.id === leg.id);
  if (!status || !canOpen(status)) return { ok: false, error: "Finish the earlier sections first." };
  const record = await ensureTrailAttempt(trail, learner);
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`trail:${trail.id}:${learner.id}`}))`;
    const row = await tx.trailAttempt.findUniqueOrThrow({
      where: { id: record.id },
      select: { progress: true },
    });
    const progress = { ...parseTrailProgress(row.progress), [leg.id]: { done: true } };
    await tx.trailAttempt.update({ where: { id: record.id }, data: { progress } });
  });
  return { ok: true };
}

/**
 * May this learner work on a questions lesson right now? The lesson must sit in a Trail the
 * learner may open, and its section must not be locked. Checked on every answer, so a learner
 * who holds the address of a locked section still cannot work on it.
 */
export async function questionsOpenFor(lessonId: string, learner: Learner): Promise<boolean> {
  const legs = await db.trailLeg.findMany({
    where: { lessonId },
    select: { id: true, trail: { select: { shareSlug: true } } },
  });
  for (const leg of legs) {
    const trail = await getPlayableTrail(leg.trail.shareSlug);
    if (!trail) continue;
    const view = await trailView(trail, learner);
    const status = view.summary.legs.find((l) => l.id === leg.id);
    if (status && canOpen(status)) return true;
  }
  return false;
}
