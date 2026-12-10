import "server-only";
import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isBlankHtml } from "@/lib/html-text";
import { roundScore } from "@/lib/player/grading";
import { sanitizeRichText } from "@/lib/richtext";
import {
  learnerKey,
  type LegLearner,
  legLearners,
  type RosterEntry,
  type TrailGrades,
  trailGrid,
} from "@/lib/trail/grades";
import { type LegInput, lessonAvailable } from "@/lib/trail/progress";
import {
  LEG_LABELS,
  LEG_TYPES,
  type LegTypeName,
  parseTextContent,
  parseTrailProgress,
  parseTrailSettings,
  QUESTION_LEGS,
  TEXT_PAGE_MAX,
  trailInputSchema,
} from "@/lib/trail/schema";
import type { DashboardTrail, EditorTrail, TrailResult } from "@/lib/trail/types";
import { type Instructor, previewLearner } from "./editor";
import { getGradebook } from "./gradebook";

// Server side of the Trail editor and Trail grades. Every function takes the signed-in
// instructor and touches only rows that instructor owns.

type Simple = { ok: true } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });
const GONE = "This Trail no longer exists.";
const MAX_TRAILS = 200;
const MAX_LEGS = 50;
const REAL = { learner: { isPreview: false } };
const slug = () => randomBytes(6).toString("base64url");

export async function dashboardTrails(instructor: Instructor): Promise<DashboardTrail[]> {
  const trails = await db.trail.findMany({
    where: { ownerId: instructor.id },
    orderBy: { title: "asc" },
    select: {
      id: true,
      title: true,
      status: true,
      shareSlug: true,
      _count: { select: { legs: true, attempts: { where: REAL } } },
    },
  });
  return trails.map((t) => ({
    id: t.id,
    title: t.title,
    status: t.status,
    shareSlug: t.shareSlug,
    legCount: t._count.legs,
    learnerCount: t._count.attempts,
  }));
}

export async function createTrail(
  instructor: Instructor,
  rawTitle: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const title = rawTitle.trim();
  if (!title || title.length > 200) return fail("Give the Trail a title of up to 200 characters.");
  if ((await db.trail.count({ where: { ownerId: instructor.id } })) >= MAX_TRAILS) {
    return fail("You have reached the Trail limit.");
  }
  const trail = await db.trail.create({
    data: { ownerId: instructor.id, title, shareSlug: slug(), settings: parseTrailSettings({}) },
    select: { id: true },
  });
  return { ok: true, id: trail.id };
}

const trailInclude = {
  legs: {
    orderBy: { position: "asc" },
    include: {
      lesson: {
        select: {
          id: true,
          title: true,
          status: true,
          kind: true,
          ownerId: true,
          archivedAt: true,
          interactions: { where: { archivedAt: null }, select: { points: true } },
          _count: { select: { attempts: { where: REAL } } },
        },
      },
    },
  },
  _count: { select: { attempts: { where: REAL } } },
} satisfies Prisma.TrailInclude;

type TrailRow = Prisma.TrailGetPayload<{ include: typeof trailInclude }>;
type LegRow = TrailRow["legs"][number];

async function ownTrail(instructor: Instructor, trailId: string): Promise<TrailRow | null> {
  return db.trail.findFirst({ where: { id: trailId, ownerId: instructor.id }, include: trailInclude });
}

/** The lesson behind a section, when it still exists and belongs to the instructor. */
function liveLesson(instructor: Instructor, leg: LegRow) {
  const lesson = leg.lesson;
  return lesson && !lesson.archivedAt && lesson.ownerId === instructor.id ? lesson : null;
}

async function toEditorTrail(instructor: Instructor, trail: TrailRow): Promise<EditorTrail> {
  const lessons = await db.lesson.findMany({
    where: { ownerId: instructor.id, archivedAt: null, kind: "VIDEO" },
    orderBy: { title: "asc" },
    select: { id: true, title: true, status: true },
  });
  return {
    id: trail.id,
    title: trail.title,
    description: trail.description ?? "",
    status: trail.status,
    shareSlug: trail.shareSlug,
    settings: parseTrailSettings(trail.settings),
    legs: trail.legs.map((leg) => {
      const lesson = liveLesson(instructor, leg);
      return {
        id: leg.id,
        type: leg.type,
        title: leg.title,
        counts: leg.counts,
        html: leg.type === "TEXT_PAGE" ? parseTextContent(leg.content).html : "",
        lessonId: lesson?.id ?? null,
        lesson: lesson
          ? {
              title: lesson.title,
              status: lesson.status,
              questionCount: lesson.interactions.length,
              learnerCount: lesson._count.attempts,
              points: roundScore(lesson.interactions.reduce((sum, i) => sum + i.points, 0)),
            }
          : null,
      };
    }),
    lessons,
    learnerCount: trail._count.attempts,
  };
}

export async function getEditorTrail(instructor: Instructor, trailId: string): Promise<EditorTrail | null> {
  const trail = await ownTrail(instructor, trailId);
  return trail ? toEditorTrail(instructor, trail) : null;
}

async function fresh(instructor: Instructor, trailId: string): Promise<TrailResult> {
  const trail = await getEditorTrail(instructor, trailId);
  return trail ? { ok: true, trail } : fail(GONE);
}

export async function saveTrail(instructor: Instructor, trailId: string, raw: unknown): Promise<TrailResult> {
  const parsed = trailInputSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the Trail details.");
  const { count } = await db.trail.updateMany({
    where: { id: trailId, ownerId: instructor.id },
    data: {
      title: parsed.data.title,
      description: parsed.data.description || null,
      settings: parsed.data.settings,
    },
  });
  return count ? fresh(instructor, trailId) : fail(GONE);
}

/** Why a section is not ready for learners, or null when it is. */
function legProblem(instructor: Instructor, leg: LegRow, number: number): string | null {
  const name = `Section ${number} (${leg.title})`;
  if (leg.type === "TEXT_PAGE") {
    return isBlankHtml(parseTextContent(leg.content).html) ? `${name} has no text yet.` : null;
  }
  const lesson = liveLesson(instructor, leg);
  if (leg.type === "VIDEO_LESSON") {
    if (!lesson || lesson.kind !== "VIDEO") return `${name} needs a video lesson. Pick one.`;
    return lesson.status === "PUBLISHED" ? null : `Publish the lesson “${lesson.title}” first (${name}).`;
  }
  if (!lesson || lesson.interactions.length === 0) return `${name} has no questions yet.`;
  return null;
}

export async function setTrailStatus(
  instructor: Instructor,
  trailId: string,
  status: "DRAFT" | "PUBLISHED",
): Promise<TrailResult> {
  const trail = await ownTrail(instructor, trailId);
  if (!trail) return fail(GONE);
  if (status === "PUBLISHED") {
    if (trail.legs.length === 0) return fail("Add at least one section before publishing.");
    for (const [index, leg] of trail.legs.entries()) {
      const problem = legProblem(instructor, leg, index + 1);
      if (problem) return fail(problem);
    }
  }
  await db.trail.update({ where: { id: trail.id }, data: { status } });
  return fresh(instructor, trailId);
}

async function ownVideoLesson(instructor: Instructor, lessonId: string | null): Promise<boolean> {
  if (!lessonId) return false;
  const where = { id: lessonId, ownerId: instructor.id, archivedAt: null, kind: "VIDEO" as const };
  return (await db.lesson.count({ where })) === 1;
}

export async function addLeg(
  instructor: Instructor,
  trailId: string,
  input: { type: string; title: string; lessonId: string | null },
): Promise<TrailResult & { legId?: string }> {
  const trail = await ownTrail(instructor, trailId);
  if (!trail) return fail(GONE);
  const type = LEG_TYPES.find((t) => t === input.type);
  if (!type) return fail("Pick a section type.");
  if (trail.legs.length >= MAX_LEGS) return fail(`A Trail holds up to ${MAX_LEGS} sections.`);
  let title = input.title.trim().slice(0, 200);
  let lessonId: string | null = null;
  if (type === "VIDEO_LESSON") {
    if (!(await ownVideoLesson(instructor, input.lessonId))) return fail("Pick one of your video lessons.");
    lessonId = input.lessonId;
    if (!title) {
      const lesson = await db.lesson.findUnique({ where: { id: lessonId! }, select: { title: true } });
      title = lesson?.title ?? "";
    }
  }
  if (!title) title = LEG_LABELS[type];
  const position = Math.max(-1, ...trail.legs.map((l) => l.position)) + 1;
  const leg = await db.$transaction(async (tx) => {
    if (QUESTION_LEGS.includes(type)) {
      const lesson = await tx.lesson.create({
        data: { ownerId: instructor.id, kind: "QUESTIONS", title, shareSlug: slug(), settings: {} },
        select: { id: true },
      });
      lessonId = lesson.id;
    }
    return tx.trailLeg.create({
      data: { trailId: trail.id, position, type, title, lessonId, content: { html: "" } },
      select: { id: true },
    });
  });
  return { ...(await fresh(instructor, trailId)), legId: leg.id };
}

export async function saveLeg(
  instructor: Instructor,
  trailId: string,
  legId: string,
  input: { title: string; counts: boolean; html: string; lessonId: string | null },
): Promise<TrailResult> {
  const trail = await ownTrail(instructor, trailId);
  const leg = trail?.legs.find((l) => l.id === legId);
  if (!trail || !leg) return fail(GONE);
  const title = input.title.trim();
  if (!title || title.length > 200) return fail("Give the section a title of up to 200 characters.");
  const data: Prisma.TrailLegUncheckedUpdateInput = { title, counts: input.counts === true };
  if (leg.type === "TEXT_PAGE") {
    // Cleaning the text may lengthen it, so the limit applies to what is stored.
    const html = sanitizeRichText(input.html);
    if (html.length > TEXT_PAGE_MAX) return fail("This page is too long. Split it into two pages.");
    data.content = { html };
  }
  if (leg.type === "VIDEO_LESSON" && input.lessonId !== leg.lessonId) {
    if (!(await ownVideoLesson(instructor, input.lessonId))) return fail("Pick one of your video lessons.");
    data.lessonId = input.lessonId;
  }
  await db.$transaction(async (tx) => {
    await tx.trailLeg.update({ where: { id: leg.id }, data });
    // The questions lesson carries the section's title into its gradebook.
    if (QUESTION_LEGS.includes(leg.type) && leg.lessonId) {
      await tx.lesson.updateMany({
        where: { id: leg.lessonId, ownerId: instructor.id, kind: "QUESTIONS" },
        data: { title },
      });
    }
  });
  return fresh(instructor, trailId);
}

export async function moveLeg(
  instructor: Instructor,
  trailId: string,
  legId: string,
  direction: -1 | 1,
): Promise<TrailResult> {
  const trail = await ownTrail(instructor, trailId);
  if (!trail) return fail(GONE);
  const ids = trail.legs.map((l) => l.id);
  const from = ids.indexOf(legId);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= ids.length) return fresh(instructor, trailId);
  [ids[from], ids[to]] = [ids[to], ids[from]];
  await db.$transaction(ids.map((id, position) => db.trailLeg.update({ where: { id }, data: { position } })));
  return fresh(instructor, trailId);
}

/**
 * Removes the questions lesson behind a section. One that real learners worked on is archived,
 * so answers and scores survive. Otherwise it is deleted.
 */
async function dropQuestions(tx: Prisma.TransactionClient, instructor: Instructor, lessonId: string) {
  const where = { id: lessonId, ownerId: instructor.id, kind: "QUESTIONS" as const };
  const used =
    (await tx.attempt.count({ where: { lessonId, ...REAL } })) +
    (await tx.discussionPost.count({ where: { interaction: { lessonId }, ...REAL } }));
  if (used > 0) await tx.lesson.updateMany({ where, data: { archivedAt: new Date() } });
  else await tx.lesson.deleteMany({ where });
}

export async function removeLeg(
  instructor: Instructor,
  trailId: string,
  legId: string,
): Promise<TrailResult> {
  const trail = await ownTrail(instructor, trailId);
  const leg = trail?.legs.find((l) => l.id === legId);
  if (!trail || !leg) return fail(GONE);
  await db.$transaction(async (tx) => {
    await tx.trailLeg.delete({ where: { id: leg.id } });
    if (QUESTION_LEGS.includes(leg.type) && leg.lessonId) await dropQuestions(tx, instructor, leg.lessonId);
    const rest = trail.legs.filter((l) => l.id !== leg.id);
    for (const [position, other] of rest.entries()) {
      await tx.trailLeg.update({ where: { id: other.id }, data: { position } });
    }
  });
  return fresh(instructor, trailId);
}

/** Removes a Trail. Video lessons stay on the dashboard. Answered questions are archived. */
export async function removeTrail(instructor: Instructor, trailId: string): Promise<Simple> {
  const trail = await ownTrail(instructor, trailId);
  if (!trail) return fail(GONE);
  await db.$transaction(async (tx) => {
    for (const leg of trail.legs) {
      if (QUESTION_LEGS.includes(leg.type) && leg.lessonId) await dropQuestions(tx, instructor, leg.lessonId);
    }
    await tx.trail.delete({ where: { id: trail.id } });
  });
  return { ok: true };
}

/** Clears the instructor's earlier preview of this Trail, so every preview starts fresh. */
export async function prepareTrailPreview(
  instructor: Instructor,
  trailId: string,
): Promise<{ ok: true; learnerId: string; shareSlug: string } | { ok: false; error: string }> {
  const trail = await ownTrail(instructor, trailId);
  if (!trail) return fail(GONE);
  const learner = await previewLearner(instructor);
  const lessonIds = trail.legs.flatMap((leg) => (liveLesson(instructor, leg) ? [leg.lessonId!] : []));
  await db.$transaction([
    db.discussionPost.deleteMany({
      where: { learnerId: learner.id, interaction: { lessonId: { in: lessonIds } } },
    }),
    db.attempt.deleteMany({ where: { learnerId: learner.id, lessonId: { in: lessonIds } } }),
    db.trailAttempt.deleteMany({ where: { learnerId: learner.id, trailId: trail.id } }),
    // The preview opens straight into the first section.
    db.trailAttempt.create({ data: { learnerId: learner.id, trailId: trail.id } }),
  ]);
  return { ok: true, learnerId: learner.id, shareSlug: trail.shareSlug };
}

// ---------- Grades ----------

export async function getTrailGrades(instructor: Instructor, trailId: string): Promise<TrailGrades | null> {
  const trail = await ownTrail(instructor, trailId);
  if (!trail) return null;
  const joined = await db.trailAttempt.findMany({
    where: { trailId: trail.id, ...REAL },
    orderBy: { startedAt: "asc" },
    select: { progress: true, learner: { select: { id: true, name: true, email: true } } },
  });
  const roster: RosterEntry[] = joined.map((row) => ({
    key: learnerKey(row.learner),
    name: row.learner.name,
    email: row.learner.email,
  }));

  const legs: (LegInput & { lessonId: string | null })[] = [];
  const perLeg: Record<string, LegLearner[]> = {};
  for (const leg of trail.legs) {
    const type: LegTypeName = leg.type;
    if (type === "TEXT_PAGE") {
      legs.push({
        id: leg.id,
        title: leg.title,
        type,
        counts: leg.counts,
        available: true,
        maxScore: 0,
        lessonId: null,
      });
      perLeg[leg.id] = joined
        .filter((row) => parseTrailProgress(row.progress)[leg.id]?.done)
        .map((row) => ({
          key: learnerKey(row.learner),
          name: row.learner.name,
          email: row.learner.email,
          work: { started: true, done: true, score: 0, ungraded: 0 },
        }));
      continue;
    }
    const lesson = liveLesson(instructor, leg);
    const ready = lessonAvailable(
      type,
      lesson && { kind: lesson.kind, status: lesson.status, questionCount: lesson.interactions.length },
    );
    const gradebook = lesson && ready ? await getGradebook(instructor, lesson.id) : null;
    legs.push({
      id: leg.id,
      title: leg.title,
      type,
      counts: leg.counts,
      available: gradebook !== null,
      maxScore: gradebook?.maxScore ?? 0,
      lessonId: gradebook ? lesson!.id : null,
    });
    perLeg[leg.id] = gradebook ? legLearners(gradebook.learners) : [];
  }
  return {
    trailId: trail.id,
    title: trail.title,
    legs,
    maxScore: roundScore(legs.reduce((sum, l) => sum + (l.available && l.counts ? l.maxScore : 0), 0)),
    rows: trailGrid(legs, perLeg, roster),
  };
}
