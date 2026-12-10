import { z } from "zod";
import { isBlankHtml } from "@/lib/html-text";
import {
  configSchemas,
  feedbackSchema,
  INTERACTION_TYPES,
  type InteractionTypeName,
  jumpSchema,
  type JumpTarget,
  maxAttemptsSchema,
  pointsSchema,
} from "@/lib/interactions/schema";
import { lessonSettingsSchema } from "@/lib/lesson/settings";
import { AUTO_GRADED } from "@/lib/player/grading";
import { sanitizeRichText } from "@/lib/richtext";
import { SCORED } from "./defaults";

// Checks everything an instructor saves in the editor. Framework-free so it can be unit tested.
// Every function returns a plain message a person can act on.

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

// ---------- Lesson ----------

export const lessonInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Give the lesson a title.")
    .max(200, "Keep the title under 200 characters."),
  description: z.string().trim().max(2000, "Keep the description under 2,000 characters."),
  folderId: z.string().min(1).nullable(),
  /** ISO date-time, or null for no due date */
  dueAt: z.iso.datetime({ offset: true }).nullable(),
  settings: lessonSettingsSchema,
});
export type LessonInput = z.infer<typeof lessonInputSchema>;

// ---------- Clips ----------

export type ClipBounds = {
  id: string;
  position: number;
  startSec: number;
  endSec: number | null;
  durationSec: number | null;
};

const MAX_VIDEO_SEC = 24 * 60 * 60;
const sec = z.number().min(0).max(MAX_VIDEO_SEC);

export const clipInputSchema = z.object({
  title: z.string().trim().max(200),
  startSec: sec,
  endSec: sec.nullable(),
  durationSec: sec.nullable(),
  skipSegments: z.array(z.object({ startSec: sec, endSec: sec })).max(50),
});
export type ClipInput = z.infer<typeof clipInputSchema>;

export function validateClip(raw: unknown): Result<ClipInput> {
  const parsed = clipInputSchema.safeParse(raw);
  if (!parsed.success) return fail("Check the trim and skip times.");
  const clip = parsed.data;
  const end = clip.endSec ?? clip.durationSec;
  if (clip.durationSec !== null && clip.startSec >= clip.durationSec) {
    return fail("The trim start is past the end of the video.");
  }
  if (clip.endSec !== null) {
    if (clip.endSec <= clip.startSec) return fail("The trim end must come after the trim start.");
    if (clip.durationSec !== null && clip.endSec > clip.durationSec + 0.5) {
      return fail("The trim end is past the end of the video.");
    }
  }
  for (const s of clip.skipSegments) {
    if (s.endSec <= s.startSec) return fail("Each skipped part must end after it starts.");
    if (s.startSec < clip.startSec || (end !== null && s.endSec > end + 0.5)) {
      return fail("Each skipped part must sit inside the trimmed video.");
    }
  }
  const skipSegments = [...clip.skipSegments].sort((a, b) => a.startSec - b.startSec);
  return { ok: true, data: { ...clip, skipSegments } };
}

// ---------- Interactions ----------

export const interactionInputSchema = z.object({
  /** Empty for a question in a Trail section, which has no video */
  clipId: z.string().max(100),
  timeSec: sec,
  type: z.enum(INTERACTION_TYPES),
  prompt: z.string().max(20000),
  config: z.unknown(),
  points: pointsSchema,
  maxAttempts: maxAttemptsSchema,
  feedback: feedbackSchema,
  jump: jumpSchema,
});

export type InteractionData = {
  clipId: string;
  timeSec: number;
  type: InteractionTypeName;
  prompt: string;
  config: Record<string, unknown>;
  points: number;
  maxAttempts: number | null;
  feedback: { general?: string; correct?: string; incorrect?: string } | null;
  jump: { onCorrect?: JumpTarget; onIncorrect?: JumpTarget } | null;
};

const clean = (html: unknown): string => (typeof html === "string" ? sanitizeRichText(html) : "");
const optional = (html: unknown): string | undefined => {
  const cleaned = clean(html);
  return isBlankHtml(cleaned) ? undefined : cleaned;
};

function checkJump(target: JumpTarget | undefined, clips: ClipBounds[]): string | null {
  if (!target) return null;
  const clip = clips.find((c) => c.position === target.clipPosition);
  if (!clip) return "A jump points at a video part this lesson no longer has.";
  const end = clip.endSec ?? clip.durationSec;
  if (target.timeSec < clip.startSec || (end !== null && target.timeSec > end)) {
    return "A jump lands outside the trimmed video. Pick a time inside it.";
  }
  return null;
}

type RawChoice = { id?: unknown; html?: unknown; correct?: unknown; feedback?: unknown; jumpTo?: unknown };

/**
 * Cleans and checks one interaction. `appHost` is this site's own host name: a Web Embed of the
 * app itself is refused, because the embed frame would then share the app's origin.
 */
export function validateInteraction(
  raw: unknown,
  context: { clips: ClipBounds[]; appHost?: string | null; noVideo?: boolean },
): Result<InteractionData> {
  const parsed = interactionInputSchema.safeParse(raw);
  if (!parsed.success) return fail("Check the question fields and try again.");
  const input = parsed.data;
  const type = input.type;

  if (context.noVideo) {
    // Questions in a Trail section have no video: no timestamp and nowhere to jump.
    input.clipId = "";
    input.timeSec = 0;
    input.jump = {};
  } else {
    const clip = context.clips.find((c) => c.id === input.clipId);
    if (!clip) return fail("This video part is no longer in the lesson.");
    const end = clip.endSec ?? clip.durationSec;
    if (end !== null && input.timeSec > end + 0.5) return fail("The time is past the end of the video.");
  }

  const prompt = clean(input.prompt);
  if (isBlankHtml(prompt)) return fail("Write the question or prompt text.");

  const rawConfig = (
    typeof input.config === "object" && input.config !== null ? { ...input.config } : {}
  ) as Record<string, unknown>;

  // Clean every rich text field inside the config before the schema sees it.
  if (Array.isArray(rawConfig.choices)) {
    const choices = (rawConfig.choices as RawChoice[]).map((choice) => ({
      ...choice,
      html: clean(choice.html),
      feedback: optional(choice.feedback),
      ...(context.noVideo ? { jumpTo: undefined } : {}),
    }));
    if (choices.length < 2) return fail("Add at least two choices.");
    if (choices.some((c) => isBlankHtml(c.html)))
      return fail("Fill in every choice, or remove the empty ones.");
    const marked = choices.filter((c) => c.correct === true).length;
    if (type === "MULTIPLE_CHOICE" && marked !== 1) return fail("Mark exactly one choice as correct.");
    if (type === "CHECK_ALL" && marked === 0) return fail("Mark at least one choice as correct.");
    rawConfig.choices = choices;
  }
  if (type === "FILL_BLANK") {
    const blanks = Array.isArray(rawConfig.blanks) ? (rawConfig.blanks as { accepted?: unknown[] }[]) : [];
    if (blanks.length === 0) return fail("Add at least one blank. Put the answer in [square brackets].");
    if (blanks.some((b) => !Array.isArray(b.accepted) || b.accepted.length === 0)) {
      return fail("Each blank needs at least one accepted answer inside its brackets.");
    }
  }
  if (type === "FREE_RESPONSE") rawConfig.rubric = optional(rawConfig.rubric);
  if (type === "REFLECTIVE_PAUSE") {
    const url = typeof rawConfig.imageUrl === "string" ? rawConfig.imageUrl.trim() : "";
    if (!url) {
      delete rawConfig.imageUrl;
      delete rawConfig.imageAlt;
    } else {
      if (!/^https:\/\//i.test(url)) return fail("The image address must start with https://");
      rawConfig.imageUrl = url;
      rawConfig.imageAlt = typeof rawConfig.imageAlt === "string" ? rawConfig.imageAlt.trim() : "";
    }
  }
  if (type === "WEB_EMBED") {
    const url = typeof rawConfig.url === "string" ? rawConfig.url.trim() : "";
    const title = typeof rawConfig.title === "string" ? rawConfig.title.trim() : "";
    if (!url) return fail("Enter the web address to embed.");
    if (!title) return fail("Give the embedded page a short title. Screen readers announce it.");
    rawConfig.url = url;
    rawConfig.title = title;
    try {
      if (context.appHost && new URL(url).hostname.toLowerCase() === context.appHost.toLowerCase()) {
        return fail("Switchback pages cannot be embedded inside a lesson.");
      }
    } catch {
      return fail("Enter a full web address that starts with https://");
    }
  }

  const config = configSchemas[type].safeParse(rawConfig);
  if (!config.success) {
    const issue = config.error.issues[0];
    const custom = issue && issue.code === "custom" ? issue.message : null;
    if (type === "WEB_EMBED") return fail("Use a public web address that starts with https://");
    return fail(custom ?? "Some question settings are missing or not valid.");
  }

  // Jumps must land on a real clip, inside its trimmed range.
  const jump = { ...input.jump };
  if (!AUTO_GRADED.includes(type)) {
    // "On correct" and "on incorrect" only mean something for auto-graded questions.
    delete jump.onCorrect;
    delete jump.onIncorrect;
  }
  const targets: (JumpTarget | undefined)[] = [jump.onCorrect, jump.onIncorrect];
  const finalConfig = config.data as Record<string, unknown>;
  if (Array.isArray(finalConfig.choices)) {
    for (const choice of finalConfig.choices as { jumpTo?: JumpTarget }[]) targets.push(choice.jumpTo);
  }
  for (const target of targets) {
    const problem = checkJump(target, context.clips);
    if (problem) return fail(problem);
  }

  const feedback = {
    general: optional(input.feedback.general),
    correct: AUTO_GRADED.includes(type) ? optional(input.feedback.correct) : undefined,
    incorrect: AUTO_GRADED.includes(type) ? optional(input.feedback.incorrect) : undefined,
  };
  const hasFeedback = Object.values(feedback).some(Boolean);
  const hasJump = Boolean(jump.onCorrect || jump.onIncorrect);

  return {
    ok: true,
    data: {
      clipId: input.clipId,
      timeSec: Math.round(input.timeSec * 10) / 10,
      type,
      prompt,
      config: finalConfig,
      points: SCORED.includes(type) ? input.points : 0,
      maxAttempts: AUTO_GRADED.includes(type) ? input.maxAttempts : 1,
      feedback: hasFeedback ? JSON.parse(JSON.stringify(feedback)) : null,
      jump: hasJump ? jump : null,
    },
  };
}
