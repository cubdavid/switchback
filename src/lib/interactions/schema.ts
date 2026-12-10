import { z } from "zod";

export const INTERACTION_TYPES = [
  "MULTIPLE_CHOICE",
  "CHECK_ALL",
  "FILL_BLANK",
  "FREE_RESPONSE",
  "POLL",
  "DISCUSSION",
  "REFLECTIVE_PAUSE",
  "WEB_EMBED",
] as const;
export type InteractionTypeName = (typeof INTERACTION_TYPES)[number];

export const INTERACTION_LABELS: Record<InteractionTypeName, string> = {
  MULTIPLE_CHOICE: "Multiple Choice",
  CHECK_ALL: "Check All That Apply",
  FILL_BLANK: "Fill in the Blank",
  FREE_RESPONSE: "Free Response",
  POLL: "Poll",
  DISCUSSION: "Discussion",
  REFLECTIVE_PAUSE: "Reflective Pause",
  WEB_EMBED: "Web Embed",
};

/** Default points per type. Types with no answer are worth 0. */
export const DEFAULT_POINTS: Record<InteractionTypeName, number> = {
  MULTIPLE_CHOICE: 1,
  CHECK_ALL: 1,
  FILL_BLANK: 1,
  FREE_RESPONSE: 3,
  POLL: 0,
  DISCUSSION: 0,
  REFLECTIVE_PAUSE: 0,
  WEB_EMBED: 0,
};

/** Where a jump lands: a clip of the lesson and a second in its source video. */
export const jumpTargetSchema = z.object({
  clipPosition: z.number().int().min(0),
  timeSec: z.number().min(0),
});
export type JumpTarget = z.infer<typeof jumpTargetSchema>;

/** Interaction-level jump rules. Per-choice jumps live on the choice. */
export const jumpSchema = z.object({
  onCorrect: jumpTargetSchema.optional(),
  onIncorrect: jumpTargetSchema.optional(),
});
export type JumpRules = z.infer<typeof jumpSchema>;

export const feedbackSchema = z.object({
  general: z.string().optional(),
  correct: z.string().optional(),
  incorrect: z.string().optional(),
});
export type Feedback = z.infer<typeof feedbackSchema>;

const gradedChoice = z.object({
  id: z.string().min(1),
  html: z.string().min(1),
  correct: z.boolean(),
  feedback: z.string().optional(),
  jumpTo: jumpTargetSchema.optional(),
});

const uniqueIds = (items: { id: string }[]) => new Set(items.map((i) => i.id)).size === items.length;

const multipleChoice = z
  .object({ choices: z.array(gradedChoice).min(2), shuffle: z.boolean().default(false) })
  .refine((c) => uniqueIds(c.choices), "Choice IDs must be unique")
  .refine((c) => c.choices.filter((x) => x.correct).length === 1, "Mark exactly one correct choice");

const checkAll = z
  .object({
    choices: z.array(gradedChoice).min(2),
    shuffle: z.boolean().default(false),
    partialCredit: z.boolean().default(true),
  })
  .refine((c) => uniqueIds(c.choices), "Choice IDs must be unique")
  .refine((c) => c.choices.some((x) => x.correct), "Mark at least one correct choice");

const fillBlank = z
  .object({
    /** Text with {{blankId}} placeholders */
    text: z.string().min(1),
    blanks: z
      .array(
        z.object({
          id: z.string().min(1),
          accepted: z.array(z.string().min(1)).min(1),
          caseSensitive: z.boolean().default(false),
        }),
      )
      .min(1),
    partialCredit: z.boolean().default(true),
  })
  .refine((c) => uniqueIds(c.blanks), "Blank IDs must be unique")
  .refine(
    (c) => c.blanks.every((b) => c.text.includes(`{{${b.id}}}`)),
    "Every blank needs a {{id}} placeholder in the text",
  );

const freeResponse = z.object({ rubric: z.string().optional() });

const poll = z
  .object({
    choices: z
      .array(
        z.object({ id: z.string().min(1), html: z.string().min(1), jumpTo: jumpTargetSchema.optional() }),
      )
      .min(2),
    showResults: z.boolean().default(true),
  })
  .refine((c) => uniqueIds(c.choices), "Choice IDs must be unique");

const discussion = z.object({ postBeforeSeeingReplies: z.boolean().default(false) });

const reflectivePause = z
  .object({ imageUrl: z.url().optional(), imageAlt: z.string().optional() })
  .refine((c) => !c.imageUrl || c.imageAlt !== undefined, "Images need alt text (empty for decorative)");

const webEmbed = z.object({
  url: z.url({ protocol: /^https$/ }),
  title: z.string().min(1),
});

export const configSchemas = {
  MULTIPLE_CHOICE: multipleChoice,
  CHECK_ALL: checkAll,
  FILL_BLANK: fillBlank,
  FREE_RESPONSE: freeResponse,
  POLL: poll,
  DISCUSSION: discussion,
  REFLECTIVE_PAUSE: reflectivePause,
  WEB_EMBED: webEmbed,
} satisfies Record<InteractionTypeName, z.ZodType>;

export type InteractionConfig<T extends InteractionTypeName> = z.infer<(typeof configSchemas)[T]>;

/** Validates a stored or submitted config for the given type. Throws a ZodError when invalid. */
export function parseInteractionConfig<T extends InteractionTypeName>(
  type: T,
  config: unknown,
): InteractionConfig<T> {
  return configSchemas[type].parse(config) as InteractionConfig<T>;
}

/** maxAttempts: 1 to 10, or null for unlimited. */
export const maxAttemptsSchema = z.number().int().min(1).max(10).nullable();
