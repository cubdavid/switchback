import "server-only";
import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { cuesSchema, MAX_CAPTION_FILE_BYTES, parseCaptions } from "@/lib/captions";
import { db } from "@/lib/db";
import type { InteractionDraft } from "@/lib/editor/defaults";
import { remapConfigJumps, remapJumpRules } from "@/lib/editor/jump-remap";
import type { DashboardData, EditorLesson, LessonResult } from "@/lib/editor/types";
import { type ClipBounds, lessonInputSchema, validateClip, validateInteraction } from "@/lib/editor/validate";
import { feedbackSchema, jumpSchema } from "@/lib/interactions/schema";
import { parseLessonSettings } from "@/lib/lesson/settings";
import type { SkipSegment } from "@/lib/player/engine";
import { parseVideoUrl } from "@/lib/video-url";

// Server side of the instructor dashboard and lesson editor. Every function takes the signed-in
// instructor and touches only rows that instructor owns.

export type Instructor = { id: string; email: string; name: string | null };
type Simple = { ok: true } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

const MAX_CLIPS = 20;
const MAX_INTERACTIONS = 200;
const MAX_FOLDERS = 100;
const REAL_LEARNER = { learner: { isPreview: false } } satisfies Prisma.AttemptWhereInput;

const slug = () => randomBytes(6).toString("base64url");

function parseSkips(value: unknown): SkipSegment[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (s): s is SkipSegment =>
      typeof s === "object" && s !== null && typeof s.startSec === "number" && typeof s.endSec === "number",
  );
}

// ---------- Dashboard ----------

export async function dashboardData(instructor: Instructor): Promise<DashboardData> {
  const [folders, lessons] = await Promise.all([
    db.folder.findMany({
      where: { ownerId: instructor.id },
      orderBy: [{ position: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
    db.lesson.findMany({
      where: { ownerId: instructor.id, archivedAt: null, kind: "VIDEO" },
      orderBy: { title: "asc" },
      select: {
        id: true,
        title: true,
        status: true,
        shareSlug: true,
        folderId: true,
        updatedAt: true,
        _count: {
          select: { interactions: { where: { archivedAt: null } }, attempts: { where: REAL_LEARNER } },
        },
      },
    }),
  ]);
  return {
    folders,
    lessons: lessons.map((l) => ({
      id: l.id,
      title: l.title,
      status: l.status,
      shareSlug: l.shareSlug,
      folderId: l.folderId,
      interactionCount: l._count.interactions,
      learnerCount: l._count.attempts,
      updatedAt: l.updatedAt.toISOString(),
    })),
  };
}

async function ownFolder(instructor: Instructor, folderId: string | null): Promise<boolean> {
  if (folderId === null) return true;
  return (await db.folder.count({ where: { id: folderId, ownerId: instructor.id } })) === 1;
}

export async function createFolder(instructor: Instructor, name: string): Promise<Simple> {
  const clean = name.trim();
  if (!clean || clean.length > 80) return fail("Give the folder a name of up to 80 characters.");
  if ((await db.folder.count({ where: { ownerId: instructor.id } })) >= MAX_FOLDERS) {
    return fail("You have reached the folder limit.");
  }
  await db.folder.create({ data: { ownerId: instructor.id, name: clean } });
  return { ok: true };
}

export async function renameFolder(instructor: Instructor, folderId: string, name: string): Promise<Simple> {
  const clean = name.trim();
  if (!clean || clean.length > 80) return fail("Give the folder a name of up to 80 characters.");
  const { count } = await db.folder.updateMany({
    where: { id: folderId, ownerId: instructor.id },
    data: { name: clean },
  });
  return count ? { ok: true } : fail("That folder no longer exists.");
}

/** Lessons inside a deleted folder stay. They move to "Not in a folder". */
export async function deleteFolder(instructor: Instructor, folderId: string): Promise<Simple> {
  if (!(await ownFolder(instructor, folderId))) return fail("That folder no longer exists.");
  await db.$transaction([
    db.lesson.updateMany({ where: { folderId, ownerId: instructor.id }, data: { folderId: null } }),
    db.folder.delete({ where: { id: folderId } }),
  ]);
  return { ok: true };
}

export async function moveLesson(
  instructor: Instructor,
  lessonId: string,
  folderId: string | null,
): Promise<Simple> {
  if (!(await ownFolder(instructor, folderId))) return fail("That folder no longer exists.");
  const { count } = await db.lesson.updateMany({
    where: { id: lessonId, ownerId: instructor.id, archivedAt: null, kind: "VIDEO" },
    data: { folderId },
  });
  return count ? { ok: true } : fail("That lesson no longer exists.");
}

// ---------- Lessons ----------

export async function createLesson(
  instructor: Instructor,
  input: { title: string; videoUrl: string; folderId: string | null },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const title = input.title.trim();
  if (!title || title.length > 200) return fail("Give the lesson a title of up to 200 characters.");
  const video = parseVideoUrl(input.videoUrl);
  if (!video) return fail("Paste a YouTube or Vimeo video address.");
  if (!(await ownFolder(instructor, input.folderId))) return fail("That folder no longer exists.");
  const lesson = await db.lesson.create({
    data: {
      ownerId: instructor.id,
      folderId: input.folderId,
      title,
      shareSlug: slug(),
      settings: parseLessonSettings({}),
      clips: { create: { position: 0, provider: video.provider, videoRef: video.videoRef } },
    },
    select: { id: true },
  });
  return { ok: true, id: lesson.id };
}

const editorInclude = {
  clips: {
    orderBy: { position: "asc" },
    include: { captionTracks: { select: { id: true, label: true, language: true, cues: true } } },
  },
  interactions: {
    where: { archivedAt: null },
    orderBy: [{ timeSec: "asc" }, { position: "asc" }],
    include: { _count: { select: { responses: { where: { attempt: REAL_LEARNER } } } } },
  },
  trailLegs: { take: 1, select: { type: true, trail: { select: { id: true, title: true } } } },
  _count: { select: { attempts: { where: REAL_LEARNER } } },
} satisfies Prisma.LessonInclude;

type LessonRow = Prisma.LessonGetPayload<{ include: typeof editorInclude }>;

async function ownLesson(instructor: Instructor, lessonId: string): Promise<LessonRow | null> {
  return db.lesson.findFirst({
    where: { id: lessonId, ownerId: instructor.id, archivedAt: null },
    include: editorInclude,
  });
}

async function toEditorLesson(instructor: Instructor, lesson: LessonRow): Promise<EditorLesson> {
  const folders = await db.folder.findMany({
    where: { ownerId: instructor.id },
    orderBy: [{ position: "asc" }, { name: "asc" }],
    select: { id: true, name: true },
  });
  const leg = lesson.kind === "QUESTIONS" ? lesson.trailLegs[0] : undefined;
  return {
    id: lesson.id,
    kind: lesson.kind,
    trail: leg ? { id: leg.trail.id, title: leg.trail.title, legType: leg.type } : null,
    title: lesson.title,
    description: lesson.description ?? "",
    status: lesson.status,
    shareSlug: lesson.shareSlug,
    copyToken: lesson.copyToken,
    dueAt: lesson.dueAt?.toISOString() ?? null,
    folderId: lesson.folderId,
    settings: parseLessonSettings(lesson.settings),
    clips: lesson.clips.map((c) => ({
      id: c.id,
      position: c.position,
      provider: c.provider,
      videoRef: c.videoRef,
      title: c.title ?? "",
      durationSec: c.durationSec,
      startSec: c.startSec,
      endSec: c.endSec,
      skipSegments: parseSkips(c.skipSegments),
      captions: c.captionTracks.map((t) => ({
        id: t.id,
        label: t.label,
        language: t.language,
        cueCount: Array.isArray(t.cues) ? t.cues.length : 0,
      })),
    })),
    interactions: lesson.interactions.map((i) => ({
      id: i.id,
      clipId: i.clipId ?? "",
      timeSec: i.timeSec,
      type: i.type,
      prompt: i.prompt,
      config: (i.config ?? {}) as Record<string, unknown>,
      points: i.points,
      maxAttempts: i.maxAttempts,
      feedback: feedbackSchema.catch({}).parse(i.feedback ?? {}),
      jump: jumpSchema.catch({}).parse(i.jump ?? {}),
      responseCount: i._count.responses,
    })),
    folders,
    learnerCount: lesson._count.attempts,
  };
}

export async function getEditorLesson(
  instructor: Instructor,
  lessonId: string,
): Promise<EditorLesson | null> {
  const lesson = await ownLesson(instructor, lessonId);
  return lesson ? toEditorLesson(instructor, lesson) : null;
}

/** Reloads the lesson after a change, so the editor always shows what is stored. */
async function fresh(instructor: Instructor, lessonId: string): Promise<LessonResult> {
  const lesson = await getEditorLesson(instructor, lessonId);
  return lesson ? { ok: true, lesson } : fail("This lesson no longer exists.");
}

const GONE = "This lesson no longer exists.";

export async function saveLesson(
  instructor: Instructor,
  lessonId: string,
  raw: unknown,
): Promise<LessonResult> {
  const parsed = lessonInputSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the lesson details.");
  const input = parsed.data;
  if (!(await ownFolder(instructor, input.folderId))) return fail("That folder no longer exists.");
  const { count } = await db.lesson.updateMany({
    where: { id: lessonId, ownerId: instructor.id, archivedAt: null },
    data: {
      title: input.title,
      description: input.description || null,
      folderId: input.folderId,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
      settings: input.settings,
    },
  });
  return count ? fresh(instructor, lessonId) : fail(GONE);
}

export async function setStatus(
  instructor: Instructor,
  lessonId: string,
  status: "DRAFT" | "PUBLISHED",
): Promise<LessonResult> {
  const lesson = await ownLesson(instructor, lessonId);
  if (!lesson || lesson.kind !== "VIDEO") return fail(GONE);
  if (status === "PUBLISHED" && lesson.clips.length === 0) return fail("Add a video before publishing.");
  await db.lesson.update({ where: { id: lesson.id }, data: { status } });
  return fresh(instructor, lessonId);
}

/** Copies a lesson's content (clips, interactions, captions). Learner work is never copied. */
async function duplicateLesson(sourceId: string, ownerId: string, title: string, folderId: string | null) {
  const source = await db.lesson.findUniqueOrThrow({
    where: { id: sourceId },
    include: {
      clips: { orderBy: { position: "asc" }, include: { captionTracks: true } },
      interactions: { where: { archivedAt: null } },
    },
  });
  return db.$transaction(async (tx) => {
    const lesson = await tx.lesson.create({
      data: {
        ownerId,
        folderId,
        title: title.slice(0, 200),
        description: source.description,
        mode: source.mode,
        settings: source.settings ?? {},
        shareSlug: slug(),
      },
    });
    for (const clip of source.clips) {
      const created = await tx.clip.create({
        data: {
          lessonId: lesson.id,
          position: clip.position,
          provider: clip.provider,
          videoRef: clip.videoRef,
          title: clip.title,
          durationSec: clip.durationSec,
          startSec: clip.startSec,
          endSec: clip.endSec,
          skipSegments: clip.skipSegments ?? [],
          captionTracks: {
            create: clip.captionTracks.map((t) => ({
              language: t.language,
              label: t.label,
              cues: t.cues ?? [],
            })),
          },
        },
      });
      const mine = source.interactions.filter((i) => i.clipId === clip.id);
      if (mine.length > 0) {
        await tx.interaction.createMany({
          data: mine.map((i) => ({
            lessonId: lesson.id,
            clipId: created.id,
            timeSec: i.timeSec,
            position: i.position,
            type: i.type,
            prompt: i.prompt,
            config: i.config ?? {},
            points: i.points,
            maxAttempts: i.maxAttempts,
            feedback: i.feedback ?? Prisma.JsonNull,
            jump: i.jump ?? Prisma.JsonNull,
          })),
        });
      }
    }
    return lesson.id;
  });
}

export async function copyLesson(
  instructor: Instructor,
  lessonId: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const lesson = await db.lesson.findFirst({
    where: { id: lessonId, ownerId: instructor.id, archivedAt: null, kind: "VIDEO" },
    select: { id: true, title: true, folderId: true },
  });
  if (!lesson) return fail(GONE);
  return {
    ok: true,
    id: await duplicateLesson(lesson.id, instructor.id, `Copy of ${lesson.title}`, lesson.folderId),
  };
}

/**
 * Removes a lesson from the dashboard. A lesson learners have worked on is archived, so their
 * answers and scores survive. A lesson nobody has taken is deleted outright.
 */
export async function removeLesson(instructor: Instructor, lessonId: string): Promise<Simple> {
  const lesson = await ownLesson(instructor, lessonId);
  // The questions of a Trail section are removed with their section, not from here.
  if (!lesson || lesson.kind !== "VIDEO") return fail(GONE);
  if (lesson._count.attempts > 0) {
    await db.lesson.update({ where: { id: lesson.id }, data: { archivedAt: new Date(), copyToken: null } });
  } else {
    await db.lesson.delete({ where: { id: lesson.id } });
  }
  return { ok: true };
}

// ---------- Share a copy with a colleague ----------

export async function setCopyLink(
  instructor: Instructor,
  lessonId: string,
  enabled: boolean,
): Promise<LessonResult> {
  const { count } = await db.lesson.updateMany({
    where: { id: lessonId, ownerId: instructor.id, archivedAt: null, kind: "VIDEO" },
    data: { copyToken: enabled ? randomBytes(24).toString("base64url") : null },
  });
  return count ? fresh(instructor, lessonId) : fail(GONE);
}

export async function lessonByCopyToken(token: string) {
  if (!token || token.length < 20) return null;
  const lesson = await db.lesson.findFirst({
    where: { copyToken: token, archivedAt: null },
    select: {
      title: true,
      description: true,
      owner: { select: { name: true } },
      _count: { select: { interactions: { where: { archivedAt: null } }, clips: true } },
    },
  });
  if (!lesson) return null;
  return {
    title: lesson.title,
    description: lesson.description,
    ownerName: lesson.owner.name,
    interactionCount: lesson._count.interactions,
    clipCount: lesson._count.clips,
  };
}

export async function acceptCopy(
  instructor: Instructor,
  token: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!token || token.length < 20) return fail("This copy link is not valid.");
  const lesson = await db.lesson.findFirst({
    where: { copyToken: token, archivedAt: null },
    select: { id: true, title: true },
  });
  if (!lesson) return fail("This copy link was turned off.");
  return { ok: true, id: await duplicateLesson(lesson.id, instructor.id, lesson.title, null) };
}

// ---------- Clips ----------

const bounds = (lesson: LessonRow): ClipBounds[] =>
  lesson.clips.map((c) => ({
    id: c.id,
    position: c.position,
    startSec: c.startSec,
    endSec: c.endSec,
    durationSec: c.durationSec,
  }));

export async function addClip(
  instructor: Instructor,
  lessonId: string,
  videoUrl: string,
): Promise<LessonResult> {
  const lesson = await ownLesson(instructor, lessonId);
  if (!lesson) return fail(GONE);
  const video = parseVideoUrl(videoUrl);
  if (!video) return fail("Paste a YouTube or Vimeo video address.");
  if (lesson.clips.length >= MAX_CLIPS) return fail(`A lesson holds up to ${MAX_CLIPS} video parts.`);
  await db.clip.create({
    data: {
      lessonId: lesson.id,
      position: Math.max(-1, ...lesson.clips.map((c) => c.position)) + 1,
      provider: video.provider,
      videoRef: video.videoRef,
    },
  });
  return fresh(instructor, lessonId);
}

export async function saveClip(
  instructor: Instructor,
  lessonId: string,
  clipId: string,
  raw: unknown,
): Promise<LessonResult> {
  const lesson = await ownLesson(instructor, lessonId);
  if (!lesson || !lesson.clips.some((c) => c.id === clipId)) return fail(GONE);
  const checked = validateClip(raw);
  if (!checked.ok) return checked;
  const clip = checked.data;
  await db.clip.update({
    where: { id: clipId },
    data: {
      title: clip.title || null,
      startSec: clip.startSec,
      endSec: clip.endSec,
      durationSec: clip.durationSec,
      skipSegments: clip.skipSegments,
    },
  });
  return fresh(instructor, lessonId);
}

/** Stores the length the video player reported. Only fills a missing or changed value. */
export async function setClipDuration(
  instructor: Instructor,
  lessonId: string,
  clipId: string,
  durationSec: number,
): Promise<Simple> {
  if (!Number.isFinite(durationSec) || durationSec <= 0 || durationSec > 24 * 60 * 60)
    return fail("Bad length.");
  const { count } = await db.clip.updateMany({
    where: { id: clipId, lessonId, lesson: { ownerId: instructor.id, archivedAt: null } },
    data: { durationSec },
  });
  return count ? { ok: true } : fail(GONE);
}

/** Writes new clip positions and rewrites every jump that names a clip by position. */
async function reposition(tx: Prisma.TransactionClient, lesson: LessonRow, orderedClipIds: string[]) {
  const map = new Map<number, number>();
  for (const clip of lesson.clips) {
    const next = orderedClipIds.indexOf(clip.id);
    if (next >= 0) map.set(clip.position, next);
  }
  for (const [index, id] of orderedClipIds.entries()) {
    await tx.clip.update({ where: { id }, data: { position: index } });
  }
  // Learners part-way through keep their place. One who was inside a removed part starts the
  // part that took its place.
  const last = Math.max(0, orderedClipIds.length - 1);
  const open = await tx.attempt.findMany({
    where: { lessonId: lesson.id, status: "IN_PROGRESS" },
    select: { id: true, clipPosition: true },
  });
  for (const attempt of open) {
    const next = map.get(attempt.clipPosition);
    if (next === attempt.clipPosition) continue;
    await tx.attempt.update({
      where: { id: attempt.id },
      data:
        next === undefined
          ? { clipPosition: Math.min(attempt.clipPosition, last), positionSec: 0 }
          : { clipPosition: next },
    });
  }
  const interactions = await tx.interaction.findMany({
    where: { lessonId: lesson.id },
    select: { id: true, config: true, jump: true },
  });
  for (const i of interactions) {
    const jump = remapJumpRules(i.jump, map);
    const config = remapConfigJumps(i.config, map);
    if (
      JSON.stringify(jump) === JSON.stringify(i.jump ?? null) &&
      JSON.stringify(config) === JSON.stringify(i.config)
    ) {
      continue;
    }
    await tx.interaction.update({
      where: { id: i.id },
      data: { jump: jump ?? Prisma.JsonNull, config: (config ?? {}) as Prisma.InputJsonValue },
    });
  }
}

export async function moveClip(
  instructor: Instructor,
  lessonId: string,
  clipId: string,
  direction: -1 | 1,
): Promise<LessonResult> {
  const lesson = await ownLesson(instructor, lessonId);
  if (!lesson) return fail(GONE);
  const ids = lesson.clips.map((c) => c.id);
  const from = ids.indexOf(clipId);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= ids.length) return fresh(instructor, lessonId);
  [ids[from], ids[to]] = [ids[to], ids[from]];
  await db.$transaction((tx) => reposition(tx, lesson, ids));
  return fresh(instructor, lessonId);
}

export async function removeClip(
  instructor: Instructor,
  lessonId: string,
  clipId: string,
): Promise<LessonResult> {
  const lesson = await ownLesson(instructor, lessonId);
  if (!lesson || !lesson.clips.some((c) => c.id === clipId)) return fail(GONE);
  if (lesson.clips.length === 1) return fail("A lesson needs at least one video.");
  const answered =
    (await db.response.count({ where: { interaction: { clipId }, attempt: REAL_LEARNER } })) +
    (await db.discussionPost.count({ where: { interaction: { clipId }, learner: { isPreview: false } } }));
  if (answered > 0) {
    return fail("Learners have answered questions in this part, so it cannot be removed.");
  }
  await db.$transaction(async (tx) => {
    await tx.clip.delete({ where: { id: clipId } });
    await reposition(
      tx,
      lesson,
      lesson.clips.filter((c) => c.id !== clipId).map((c) => c.id),
    );
  });
  return fresh(instructor, lessonId);
}

// ---------- Interactions ----------

export async function saveInteraction(
  instructor: Instructor,
  lessonId: string,
  draft: InteractionDraft,
  appHost: string | null,
): Promise<LessonResult & { savedId?: string }> {
  const lesson = await ownLesson(instructor, lessonId);
  if (!lesson) return fail(GONE);
  const noVideo = lesson.kind === "QUESTIONS";
  const checked = validateInteraction(draft, { clips: bounds(lesson), appHost, noVideo });
  if (!checked.ok) return checked;
  const data = checked.data;
  const fields = {
    clipId: data.clipId || null,
    timeSec: data.timeSec,
    prompt: data.prompt,
    config: data.config as Prisma.InputJsonValue,
    points: data.points,
    maxAttempts: data.maxAttempts,
    feedback: data.feedback ?? Prisma.JsonNull,
    jump: data.jump ?? Prisma.JsonNull,
  };
  let savedId: string;
  if (draft.id) {
    const existing = lesson.interactions.find((i) => i.id === draft.id);
    if (!existing) return fail("This question was removed.");
    if (existing.type !== data.type) return fail("A question keeps its type. Add a new one instead.");
    await db.interaction.update({ where: { id: existing.id }, data: fields });
    savedId = existing.id;
  } else {
    if (lesson.interactions.length >= MAX_INTERACTIONS) {
      return fail(`A lesson holds up to ${MAX_INTERACTIONS} interactions.`);
    }
    // In a section with no video every question shares time zero, so position is the order.
    const sameTime = lesson.interactions.filter(
      (i) => (i.clipId ?? "") === data.clipId && i.timeSec === data.timeSec,
    );
    const created = await db.interaction.create({
      data: {
        ...fields,
        lessonId: lesson.id,
        type: data.type,
        position: Math.max(-1, ...sameTime.map((i) => i.position)) + 1,
      },
    });
    savedId = created.id;
  }
  return { ...(await fresh(instructor, lessonId)), savedId };
}

/** Moves a marker on the timeline without touching the rest of the interaction. */
export async function moveInteraction(
  instructor: Instructor,
  lessonId: string,
  interactionId: string,
  timeSec: number,
): Promise<LessonResult> {
  const lesson = await ownLesson(instructor, lessonId);
  const interaction = lesson?.interactions.find((i) => i.id === interactionId);
  if (!lesson || !interaction) return fail(GONE);
  const clip = lesson.clips.find((c) => c.id === interaction.clipId);
  const end = clip?.endSec ?? clip?.durationSec ?? null;
  if (!Number.isFinite(timeSec) || timeSec < 0 || (end !== null && timeSec > end + 0.5)) {
    return fail("That time is outside the video.");
  }
  await db.interaction.update({
    where: { id: interaction.id },
    data: { timeSec: Math.round(timeSec * 10) / 10 },
  });
  return fresh(instructor, lessonId);
}

/** Changes the order of the questions in a Trail section (a lesson with no video). */
export async function moveQuestion(
  instructor: Instructor,
  lessonId: string,
  interactionId: string,
  direction: -1 | 1,
): Promise<LessonResult> {
  const lesson = await ownLesson(instructor, lessonId);
  if (!lesson || lesson.kind !== "QUESTIONS") return fail(GONE);
  const ids = lesson.interactions.map((i) => i.id);
  const from = ids.indexOf(interactionId);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= ids.length) return fresh(instructor, lessonId);
  [ids[from], ids[to]] = [ids[to], ids[from]];
  await db.$transaction(
    ids.map((id, position) => db.interaction.update({ where: { id }, data: { position } })),
  );
  return fresh(instructor, lessonId);
}

/** Answered interactions are archived, so graded work survives. Others are deleted. */
export async function removeInteraction(
  instructor: Instructor,
  lessonId: string,
  interactionId: string,
): Promise<LessonResult> {
  const lesson = await ownLesson(instructor, lessonId);
  const interaction = lesson?.interactions.find((i) => i.id === interactionId);
  if (!lesson || !interaction) return fail(GONE);
  const posts = await db.discussionPost.count({
    where: { interactionId: interaction.id, learner: { isPreview: false } },
  });
  if (interaction._count.responses > 0 || posts > 0) {
    await db.interaction.update({ where: { id: interaction.id }, data: { archivedAt: new Date() } });
  } else {
    await db.interaction.delete({ where: { id: interaction.id } });
  }
  return fresh(instructor, lessonId);
}

// ---------- Captions ----------

export async function addCaptions(
  instructor: Instructor,
  lessonId: string,
  clipId: string,
  input: { text: string; label: string; language: string },
): Promise<LessonResult> {
  const lesson = await ownLesson(instructor, lessonId);
  const clip = lesson?.clips.find((c) => c.id === clipId);
  if (!lesson || !clip) return fail(GONE);
  if (clip.captionTracks.length >= 10) return fail("A video part holds up to 10 caption tracks.");
  if (Buffer.byteLength(input.text, "utf8") > MAX_CAPTION_FILE_BYTES) {
    return fail("That caption file is larger than 2 MB.");
  }
  const label = input.label.trim().slice(0, 60) || "English";
  const language = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(input.language.trim())
    ? input.language.trim()
    : "en";
  let cues;
  try {
    cues = cuesSchema.parse(parseCaptions(input.text));
  } catch (error) {
    return fail(
      error instanceof Error && error.message.startsWith("No captions")
        ? error.message
        : "That caption file could not be read. Upload a .vtt or .srt file.",
    );
  }
  await db.captionTrack.create({ data: { clipId, label, language, cues } });
  return fresh(instructor, lessonId);
}

export async function removeCaptions(
  instructor: Instructor,
  lessonId: string,
  trackId: string,
): Promise<LessonResult> {
  const { count } = await db.captionTrack.deleteMany({
    where: { id: trackId, clip: { lessonId, lesson: { ownerId: instructor.id, archivedAt: null } } },
  });
  return count ? fresh(instructor, lessonId) : fail("That caption track was already removed.");
}

// ---------- Preview as a learner ----------

/**
 * Finds or creates the instructor's preview learner and clears its earlier tries at this lesson,
 * so every preview starts fresh. Preview learners stay out of gradebooks.
 */
export async function preparePreview(
  instructor: Instructor,
  lessonId: string,
): Promise<{ ok: true; learnerId: string; shareSlug: string } | { ok: false; error: string }> {
  const lesson = await db.lesson.findFirst({
    where: { id: lessonId, ownerId: instructor.id, archivedAt: null, kind: "VIDEO" },
    select: { id: true, shareSlug: true },
  });
  if (!lesson) return fail(GONE);
  const learner = await previewLearner(instructor);
  await db.$transaction([
    db.discussionPost.deleteMany({ where: { learnerId: learner.id, interaction: { lessonId: lesson.id } } }),
    db.attempt.deleteMany({ where: { learnerId: learner.id, lessonId: lesson.id } }),
  ]);
  return { ok: true, learnerId: learner.id, shareSlug: lesson.shareSlug };
}

/** Finds or creates the instructor's preview learner. */
export async function previewLearner(instructor: Instructor): Promise<{ id: string }> {
  return (
    (await db.learner.findFirst({
      where: { isPreview: true, email: instructor.email },
      select: { id: true },
    })) ??
    (await db.learner.create({
      data: {
        isPreview: true,
        email: instructor.email,
        name: `${instructor.name ?? "Instructor"} (preview)`,
      },
      select: { id: true },
    }))
  );
}
