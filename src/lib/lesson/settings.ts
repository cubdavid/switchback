import { z } from "zod";

export const lessonSettingsSchema = z.object({
  /** Best-effort on YouTube and Vimeo: a forward seek past the furthest point watched is sent back. */
  allowSkipAhead: z.boolean().default(false),
  allowSpeedChange: z.boolean().default(true),
  allowRetakes: z.boolean().default(false),
  showCaptions: z.boolean().default(true),
  showTranscript: z.boolean().default(true),
  /** Class notes: learners post timestamped notes and replies on the video. */
  notesEnabled: z.boolean().default(false),
  /** Points for taking part. 0 means notes carry no points. */
  notesPoints: z.number().min(0).max(100).default(0),
  /** How many notes and replies earn the points */
  notesTargetNotes: z.number().int().min(0).max(20).default(1),
  notesTargetReplies: z.number().int().min(0).max(20).default(0),
});

export type LessonSettings = z.infer<typeof lessonSettingsSchema>;

/** Parses stored settings JSON and fills in defaults for missing keys. */
export function parseLessonSettings(value: unknown): LessonSettings {
  return lessonSettingsSchema.parse(value ?? {});
}
