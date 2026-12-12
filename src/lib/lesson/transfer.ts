import { z } from "zod";
import { cuesSchema } from "@/lib/captions";
import { clipInputSchema, interactionInputSchema } from "@/lib/editor/validate";
import { videoWatchUrl } from "@/lib/video-url";

// The lesson file an instructor exports and imports. It holds lesson content only: video
// addresses, trims, questions with their answers and feedback, settings and captions.
// It never holds learners, answers, scores, share links or anything from Canvas.
// Framework-free so it can be unit tested. The server validates each part again on import.

export const LESSON_FILE_KIND = "switchback-lesson";
export const LESSON_FILE_VERSION = 1;
/** Vercel accepts request bodies up to 4.5 MB. Captions are the only large part of a file. */
export const MAX_LESSON_FILE_BYTES = 4 * 1024 * 1024;

const captionSchema = z.object({
  language: z.string().trim().min(1).max(20),
  label: z.string().trim().min(1).max(60),
  cues: cuesSchema,
});

const clipSchema = clipInputSchema.extend({
  provider: z.enum(["YOUTUBE", "VIMEO"]),
  videoRef: z.string().min(1).max(300),
  /** For a person reading the file. Import ignores it. */
  watchUrl: z.string().max(400).optional(),
  captions: z.array(captionSchema).max(10).default([]),
});

/** An interaction names its video part by position in `clips`. */
const interactionSchema = interactionInputSchema.omit({ clipId: true }).extend({
  clip: z.number().int().min(0).max(19),
});

export const lessonFileSchema = z.object({
  kind: z.literal(LESSON_FILE_KIND),
  version: z.literal(LESSON_FILE_VERSION),
  exportedAt: z.string().max(40).optional(),
  lesson: z.object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(2000).default(""),
    /** Checked by the lesson settings schema on import. Unknown keys fall back to defaults. */
    settings: z.unknown(),
    clips: z.array(clipSchema).min(1).max(20),
    interactions: z.array(interactionSchema).max(200),
  }),
});
export type LessonFile = z.infer<typeof lessonFileSchema>;

export type ExportSource = {
  title: string;
  description: string;
  settings: unknown;
  clips: (Omit<z.input<typeof clipSchema>, "watchUrl" | "captions"> & {
    id: string;
    captions: z.input<typeof captionSchema>[];
  })[];
  interactions: (Omit<z.input<typeof interactionSchema>, "clip"> & { clipId: string })[];
};

/** Builds the file from a lesson. Clip IDs become positions, so the file names no database row. */
export function buildLessonFile(source: ExportSource, now: Date): LessonFile {
  const index = new Map(source.clips.map((clip, i) => [clip.id, i]));
  return {
    kind: LESSON_FILE_KIND,
    version: LESSON_FILE_VERSION,
    exportedAt: now.toISOString(),
    lesson: {
      title: source.title,
      description: source.description,
      settings: source.settings,
      clips: source.clips.map((clip) => ({
        ...clip,
        id: undefined,
        watchUrl: videoWatchUrl({ provider: clip.provider, videoRef: clip.videoRef }),
      })) as LessonFile["lesson"]["clips"],
      interactions: source.interactions.flatMap(({ clipId, ...interaction }) => {
        const clip = index.get(clipId);
        return clip === undefined ? [] : [{ ...interaction, clip }];
      }) as LessonFile["lesson"]["interactions"],
    },
  };
}

export type ParsedFile = { ok: true; file: LessonFile } | { ok: false; error: string };

/** Reads the text of a lesson file. Every message tells the instructor what to do next. */
export function parseLessonFile(text: string): ParsedFile {
  if (text.length > MAX_LESSON_FILE_BYTES) {
    return { ok: false, error: "This file is larger than 4 MB. Remove a caption track and export again." };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "This is not a Switchback lesson file. Choose a file made with Export." };
  }
  const kind = (raw as { kind?: unknown } | null)?.kind;
  if (kind === "Switchback" || (raw as { backupVersion?: unknown } | null)?.backupVersion) {
    return {
      ok: false,
      error: "This is a full backup, not a lesson file. Export one lesson from its menu and import that.",
    };
  }
  if (kind !== LESSON_FILE_KIND) {
    return { ok: false, error: "This is not a Switchback lesson file. Choose a file made with Export." };
  }
  const version = (raw as { version?: unknown }).version;
  if (typeof version === "number" && version > LESSON_FILE_VERSION) {
    return {
      ok: false,
      error: "This file comes from a newer Switchback. Update this site, then import again.",
    };
  }
  const parsed = lessonFileSchema.safeParse(raw);
  if (!parsed.success) {
    const where = parsed.error.issues[0]?.path.join(".") ?? "";
    return {
      ok: false,
      error: `The lesson file is damaged${where ? ` (at ${where})` : ""}. Export it again.`,
    };
  }
  const { clips, interactions } = parsed.data.lesson;
  if (interactions.some((i) => i.clip >= clips.length)) {
    return {
      ok: false,
      error: "The lesson file is damaged (a question points at a missing video). Export it again.",
    };
  }
  return { ok: true, file: parsed.data };
}

/** A safe file name from a lesson title. */
export function lessonFileName(title: string): string {
  const base = title
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .toLowerCase();
  return `${base || "lesson"}.switchback.json`;
}
