import { z } from "zod";

export const lessonSettingsSchema = z.object({
  /** Best-effort on YouTube and Vimeo: a forward seek past the furthest point watched is sent back. */
  allowSkipAhead: z.boolean().default(false),
  allowSpeedChange: z.boolean().default(true),
  allowRetakes: z.boolean().default(false),
  showCaptions: z.boolean().default(true),
  showTranscript: z.boolean().default(true),
});

export type LessonSettings = z.infer<typeof lessonSettingsSchema>;

/** Parses stored settings JSON and fills in defaults for missing keys. */
export function parseLessonSettings(value: unknown): LessonSettings {
  return lessonSettingsSchema.parse(value ?? {});
}
