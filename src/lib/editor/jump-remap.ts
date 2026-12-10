import type { JumpTarget } from "@/lib/interactions/schema";

// Jumps name a clip by its position in the lesson. When clips are removed or reordered, the
// positions change, so every stored jump is rewritten. A jump to a removed clip is dropped.

type Rules = { onCorrect?: JumpTarget; onIncorrect?: JumpTarget };

function move(target: JumpTarget | undefined, map: Map<number, number>): JumpTarget | undefined {
  if (!target) return undefined;
  const next = map.get(target.clipPosition);
  return next === undefined ? undefined : { ...target, clipPosition: next };
}

/** `map` goes from the old clip position to the new one. Removed clips are absent from it. */
export function remapJumpRules(jump: unknown, map: Map<number, number>): Rules | null {
  if (typeof jump !== "object" || jump === null) return null;
  const rules = jump as Rules;
  const next: Rules = {};
  const onCorrect = move(rules.onCorrect, map);
  const onIncorrect = move(rules.onIncorrect, map);
  if (onCorrect) next.onCorrect = onCorrect;
  if (onIncorrect) next.onIncorrect = onIncorrect;
  return next.onCorrect || next.onIncorrect ? next : null;
}

/** Rewrites per-choice jumps inside an interaction config. Other config keys pass through. */
export function remapConfigJumps<T>(config: T, map: Map<number, number>): T {
  if (typeof config !== "object" || config === null) return config;
  const choices = (config as { choices?: unknown }).choices;
  if (!Array.isArray(choices)) return config;
  return {
    ...config,
    choices: choices.map((choice: { jumpTo?: JumpTarget }) => {
      if (!choice || typeof choice !== "object" || !choice.jumpTo) return choice;
      const { jumpTo, ...rest } = choice;
      const moved = move(jumpTo, map);
      return moved ? { ...rest, jumpTo: moved } : rest;
    }),
  };
}
