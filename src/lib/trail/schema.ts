import { z } from "zod";

// Shapes stored in the JSON columns of Trail, TrailLeg and TrailAttempt. In the app a Trail leg
// is called a "section".

export const LEG_TYPES = ["TEXT_PAGE", "VIDEO_LESSON", "QUIZ", "DISCUSSION", "REFLECTION"] as const;
export type LegTypeName = (typeof LEG_TYPES)[number];

export const LEG_LABELS: Record<LegTypeName, string> = {
  TEXT_PAGE: "Text page",
  VIDEO_LESSON: "Video lesson",
  QUIZ: "Quiz",
  DISCUSSION: "Discussion",
  REFLECTION: "Reflection",
};

/** Section types whose questions live in a lesson with no video. */
export const QUESTION_LEGS: readonly LegTypeName[] = ["QUIZ", "DISCUSSION", "REFLECTION"];

export const trailSettingsSchema = z.object({
  /** Each section opens only after the learner finishes the one before. */
  inOrder: z.boolean().default(false),
});
export type TrailSettings = z.infer<typeof trailSettingsSchema>;

export function parseTrailSettings(value: unknown): TrailSettings {
  return trailSettingsSchema.catch({ inOrder: false }).parse(value ?? {});
}

export const TEXT_PAGE_MAX = 50_000;

/** The body of a text page: rich text HTML, sanitized on write. */
export const textContentSchema = z.object({ html: z.string().max(TEXT_PAGE_MAX).default("") });

export function parseTextContent(value: unknown): { html: string } {
  return textContentSchema.catch({ html: "" }).parse(value ?? {});
}

/** TrailAttempt.progress: which text pages the learner marked as read. */
export const trailProgressSchema = z.record(z.string().max(100), z.object({ done: z.boolean() }));
export type TrailProgress = z.infer<typeof trailProgressSchema>;

export function parseTrailProgress(value: unknown): TrailProgress {
  return trailProgressSchema.catch({}).parse(value ?? {});
}

export const trailInputSchema = z.object({
  title: z.string().trim().min(1, "Give the Trail a title.").max(200, "Keep the title under 200 characters."),
  description: z.string().trim().max(2000, "Keep the description under 2,000 characters."),
  settings: trailSettingsSchema,
});
