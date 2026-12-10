import { z } from "zod";
import type { InteractionConfig, InteractionTypeName } from "@/lib/interactions/schema";

// Postgres text cannot hold a NUL character.
const noNul = (text: string) => text.replaceAll("\u0000", "");

/** What a learner submits for each interaction type. */
export const answerSchemas = {
  MULTIPLE_CHOICE: z.object({ choiceId: z.string().min(1).max(100) }),
  CHECK_ALL: z.object({ choiceIds: z.array(z.string().min(1).max(100)).max(50) }),
  FILL_BLANK: z.object({ blanks: z.record(z.string().max(100), z.string().max(500).transform(noNul)) }),
  FREE_RESPONSE: z.object({
    text: z.string().transform(noNul).pipe(z.string().trim().min(1).max(20000)),
  }),
  POLL: z.object({ choiceId: z.string().min(1).max(100) }),
  DISCUSSION: z.object({}),
  REFLECTIVE_PAUSE: z.object({}),
  WEB_EMBED: z.object({}),
} satisfies Record<InteractionTypeName, z.ZodType>;

export type Answer<T extends InteractionTypeName> = z.infer<(typeof answerSchemas)[T]>;

/** Types scored by the computer. Free Response is scored by the instructor. The rest have no score. */
export const AUTO_GRADED: readonly InteractionTypeName[] = ["MULTIPLE_CHOICE", "CHECK_ALL", "FILL_BLANK"];

export type GradeResult = {
  /** Share of the points earned, 0 to 1. null when the type is not auto-graded. */
  fraction: number | null;
};

/** One place for rounding scores, so partial credit never drifts in the gradebook. */
export function roundScore(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function pointsEarned(fraction: number, points: number): number {
  return roundScore(fraction * points);
}

function normalize(text: string, caseSensitive: boolean): string {
  const collapsed = text.trim().replace(/\s+/g, " ");
  return caseSensitive ? collapsed : collapsed.toLowerCase();
}

/**
 * Grades one submission. `config` and `answer` must already be parsed by their Zod schemas.
 * Throws when the answer names a choice the question does not have.
 */
export function gradeAnswer<T extends InteractionTypeName>(
  type: T,
  config: InteractionConfig<T>,
  answer: Answer<T>,
): GradeResult {
  switch (type) {
    case "MULTIPLE_CHOICE": {
      const c = config as InteractionConfig<"MULTIPLE_CHOICE">;
      const a = answer as Answer<"MULTIPLE_CHOICE">;
      const choice = c.choices.find((x) => x.id === a.choiceId);
      if (!choice) throw new Error("Unknown choice");
      return { fraction: choice.correct ? 1 : 0 };
    }
    case "CHECK_ALL": {
      const c = config as InteractionConfig<"CHECK_ALL">;
      const a = answer as Answer<"CHECK_ALL">;
      const selected = new Set(a.choiceIds);
      const ids = new Set(c.choices.map((x) => x.id));
      for (const id of selected) if (!ids.has(id)) throw new Error("Unknown choice");
      const correct = c.choices.filter((x) => x.correct);
      const hits = correct.filter((x) => selected.has(x.id)).length;
      const wrong = c.choices.filter((x) => !x.correct && selected.has(x.id)).length;
      const exact = hits === correct.length && wrong === 0;
      if (!c.partialCredit) return { fraction: exact ? 1 : 0 };
      // Right picks minus wrong picks, never below zero.
      return { fraction: exact ? 1 : Math.max(0, hits - wrong) / correct.length };
    }
    case "FILL_BLANK": {
      const c = config as InteractionConfig<"FILL_BLANK">;
      const a = answer as Answer<"FILL_BLANK">;
      const right = c.blanks.filter((blank) => {
        const typed = Object.hasOwn(a.blanks, blank.id) ? a.blanks[blank.id] : "";
        const given = normalize(typed ?? "", blank.caseSensitive);
        return (
          given !== "" &&
          blank.accepted.some((accepted) => normalize(accepted, blank.caseSensitive) === given)
        );
      }).length;
      const exact = right === c.blanks.length;
      if (!c.partialCredit) return { fraction: exact ? 1 : 0 };
      return { fraction: right / c.blanks.length };
    }
    case "POLL": {
      const c = config as InteractionConfig<"POLL">;
      const a = answer as Answer<"POLL">;
      if (!c.choices.some((x) => x.id === a.choiceId)) throw new Error("Unknown choice");
      return { fraction: null };
    }
    default:
      return { fraction: null };
  }
}
