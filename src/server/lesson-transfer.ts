import "server-only";
import { Prisma } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import {
  type ClipInput,
  type InteractionData,
  validateClip,
  validateInteraction,
} from "@/lib/editor/validate";
import { feedbackSchema, jumpSchema } from "@/lib/interactions/schema";
import { cleanText, cuesSchema } from "@/lib/captions";
import { clipInputSchema } from "@/lib/editor/validate";
import { configSchemas } from "@/lib/interactions/schema";
import { lessonSettingsSchema, parseLessonSettings } from "@/lib/lesson/settings";
import { buildLessonFile, type LessonFile, parseLessonFile } from "@/lib/lesson/transfer";
import { parseVideoUrl, type VideoRef, videoWatchUrl } from "@/lib/video-url";
import type { Instructor } from "@/server/editor";

// Export one lesson as a file and import a file as a new lesson. Content only: no learners, no
// answers, no scores, no share link. An import is treated as untrusted text: every clip,
// question and setting passes the same checks as the editor before anything is stored.

const fail = (error: string) => ({ ok: false as const, error });

export async function exportLesson(
  instructor: Instructor,
  lessonId: string,
): Promise<{ ok: true; file: LessonFile } | { ok: false; error: string }> {
  const lesson = await db.lesson.findFirst({
    where: { id: lessonId, ownerId: instructor.id, archivedAt: null, kind: "VIDEO" },
    include: {
      clips: { orderBy: { position: "asc" }, include: { captionTracks: true } },
      interactions: { where: { archivedAt: null }, orderBy: [{ timeSec: "asc" }, { position: "asc" }] },
    },
  });
  if (!lesson) return fail("That lesson no longer exists.");
  // Stored JSON is checked on the way out too, so a file this app writes is a file it reads.
  for (const [n, i] of lesson.interactions.entries()) {
    if (!configSchemas[i.type].safeParse(i.config ?? {}).success) {
      return fail(
        `Question ${n + 1} has stored data that does not pass the check. Open it in the editor, save it and export again.`,
      );
    }
  }
  const file = buildLessonFile(
    {
      title: lesson.title,
      description: lesson.description ?? "",
      settings: parseLessonSettings(lesson.settings),
      clips: lesson.clips.map((clip) => ({
        id: clip.id,
        provider: clip.provider,
        videoRef: clip.videoRef,
        title: clip.title ?? "",
        durationSec: clip.durationSec,
        startSec: clip.startSec,
        endSec: clip.endSec,
        skipSegments: clipInputSchema.shape.skipSegments.catch([]).parse(clip.skipSegments),
        captions: clip.captionTracks.map((track) => ({
          language: track.language,
          label: track.label,
          cues: cuesSchema.catch([]).parse(track.cues),
        })),
      })),
      interactions: lesson.interactions.map((i) => ({
        clipId: i.clipId ?? "",
        timeSec: i.timeSec,
        type: i.type,
        prompt: i.prompt,
        config: i.config ?? {},
        points: i.points,
        maxAttempts: i.maxAttempts,
        feedback: feedbackSchema.catch({}).parse(i.feedback ?? {}),
        jump: jumpSchema.catch({}).parse(i.jump ?? {}),
      })),
    },
    new Date(),
  );
  return { ok: true, file };
}

export async function importLesson(
  instructor: Instructor,
  text: string,
  appHost: string | null,
): Promise<{ ok: true; id: string; title: string } | { ok: false; error: string }> {
  const parsed = parseLessonFile(text);
  if (!parsed.ok) return parsed;
  const source = parsed.file.lesson;

  // Clips: the address must be a real YouTube or Vimeo reference, and trims must make sense.
  const clips: (ClipInput &
    VideoRef & {
      key: string;
      position: number;
      captions: LessonFile["lesson"]["clips"][number]["captions"];
    })[] = [];
  for (const [position, clip] of source.clips.entries()) {
    const video = parseVideoUrl(videoWatchUrl({ provider: clip.provider, videoRef: clip.videoRef }));
    if (!video || video.provider !== clip.provider) {
      return fail(`Video ${position + 1} in the file is not a YouTube or Vimeo address.`);
    }
    const checked = validateClip(clip);
    if (!checked.ok) return fail(`Video ${position + 1} in the file: ${checked.error}`);
    // The row ID does not exist yet. Questions find their clip through this stand-in.
    // Caption text gets the same cleaning as an uploaded caption file.
    const captions = clip.captions.map((track) => ({
      ...track,
      cues: track.cues.map((cue) => ({ ...cue, text: cleanText(cue.text).slice(0, 2000) })),
    }));
    clips.push({ ...checked.data, ...video, key: `clip-${position}`, position, captions });
  }
  const bounds = clips.map((clip) => ({
    id: clip.key,
    position: clip.position,
    startSec: clip.startSec,
    endSec: clip.endSec,
    durationSec: clip.durationSec,
  }));

  // Questions: the editor's own check cleans the rich text and validates each config.
  const interactions: (InteractionData & { clip: number })[] = [];
  for (const [n, { clip, ...interaction }] of source.interactions.entries()) {
    const checked = validateInteraction(
      { ...interaction, clipId: `clip-${clip}` },
      { clips: bounds, appHost },
    );
    if (!checked.ok) return fail(`Question ${n + 1} in the file: ${checked.error}`);
    interactions.push({ ...checked.data, clip });
  }

  const settings = lessonSettingsSchema.safeParse(source.settings ?? {});
  if (!settings.success)
    return fail("The settings in this file do not pass the check. Export the lesson again.");

  const title = source.title.slice(0, 200);
  const id = await db.$transaction(async (tx) => {
    const lesson = await tx.lesson.create({
      data: {
        ownerId: instructor.id,
        title,
        description: source.description.trim() || null,
        settings: settings.data,
        shareSlug: randomBytes(6).toString("base64url"),
      },
      select: { id: true },
    });
    for (const clip of clips) {
      const created = await tx.clip.create({
        data: {
          lessonId: lesson.id,
          position: clip.position,
          provider: clip.provider,
          videoRef: clip.videoRef,
          title: clip.title || null,
          durationSec: clip.durationSec,
          startSec: clip.startSec,
          endSec: clip.endSec,
          skipSegments: clip.skipSegments,
          captionTracks: { create: clip.captions },
        },
        select: { id: true },
      });
      const mine = interactions.filter((i) => i.clip === clip.position);
      if (mine.length === 0) continue;
      const seen = new Map<number, number>();
      await tx.interaction.createMany({
        data: mine.map((i) => {
          const position = seen.get(i.timeSec) ?? 0;
          seen.set(i.timeSec, position + 1);
          return {
            lessonId: lesson.id,
            clipId: created.id,
            timeSec: i.timeSec,
            position,
            type: i.type,
            prompt: i.prompt,
            config: i.config as Prisma.InputJsonValue,
            points: i.points,
            maxAttempts: i.maxAttempts,
            feedback: i.feedback ?? Prisma.JsonNull,
            jump: i.jump ?? Prisma.JsonNull,
          };
        }),
      });
    }
    return lesson.id;
  });
  return { ok: true, id, title };
}
