import type {
  InteractionConfig,
  InteractionTypeName,
  JumpRules,
  JumpTarget,
} from "@/lib/interactions/schema";
import type { Answer } from "./grading";

/**
 * Decides where the learner goes after a submission.
 * 1. A jump on the chosen answer (Multiple Choice, Poll) wins.
 * 2. Otherwise the interaction's "on correct" or "on incorrect" jump applies to graded types.
 * Returns null to continue playing from the pause point.
 */
export function resolveJump<T extends InteractionTypeName>(
  type: T,
  config: InteractionConfig<T>,
  rules: JumpRules | null,
  answer: Answer<T>,
  fraction: number | null,
): JumpTarget | null {
  if (type === "MULTIPLE_CHOICE" || type === "POLL") {
    const choices = (config as InteractionConfig<"MULTIPLE_CHOICE" | "POLL">).choices;
    const chosen = choices.find((c) => c.id === (answer as Answer<"POLL">).choiceId);
    if (chosen?.jumpTo) return chosen.jumpTo;
  }
  if (fraction === null || !rules) return null;
  return (fraction >= 1 ? rules.onCorrect : rules.onIncorrect) ?? null;
}

/** Drops a jump that points at a clip the lesson does not have. */
export function validJump(target: JumpTarget | null, clipCount: number): JumpTarget | null {
  return target && target.clipPosition < clipCount ? target : null;
}
