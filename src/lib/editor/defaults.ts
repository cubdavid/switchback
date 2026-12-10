import { DEFAULT_POINTS, type InteractionTypeName } from "@/lib/interactions/schema";
import { AUTO_GRADED } from "@/lib/player/grading";

/** Types that carry points. The rest are always worth zero. */
export const SCORED: readonly InteractionTypeName[] = [...AUTO_GRADED, "FREE_RESPONSE"];

export type InteractionDraft = {
  /** null until saved */
  id: string | null;
  clipId: string;
  timeSec: number;
  type: InteractionTypeName;
  prompt: string;
  config: Record<string, unknown>;
  points: number;
  maxAttempts: number | null;
  feedback: { general?: string; correct?: string; incorrect?: string };
  jump: {
    onCorrect?: { clipPosition: number; timeSec: number };
    onIncorrect?: { clipPosition: number; timeSec: number };
  };
};

/** A starting config for a new interaction. Text fields start empty and are filled in the editor. */
export function defaultConfig(type: InteractionTypeName): Record<string, unknown> {
  switch (type) {
    case "MULTIPLE_CHOICE":
      return {
        choices: [
          { id: "a", html: "", correct: true },
          { id: "b", html: "", correct: false },
        ],
        shuffle: false,
      };
    case "CHECK_ALL":
      return {
        choices: [
          { id: "a", html: "", correct: true },
          { id: "b", html: "", correct: false },
        ],
        shuffle: false,
        partialCredit: true,
      };
    case "FILL_BLANK":
      return { text: "", blanks: [], partialCredit: true };
    case "FREE_RESPONSE":
      return { rubric: "" };
    case "POLL":
      return {
        choices: [
          { id: "a", html: "" },
          { id: "b", html: "" },
        ],
        showResults: true,
      };
    case "DISCUSSION":
      return { postBeforeSeeingReplies: false };
    case "REFLECTIVE_PAUSE":
      return {};
    case "WEB_EMBED":
      return { url: "", title: "" };
  }
}

export function newDraft(type: InteractionTypeName, clipId: string, timeSec: number): InteractionDraft {
  return {
    id: null,
    clipId,
    timeSec,
    type,
    prompt: "",
    config: defaultConfig(type),
    points: DEFAULT_POINTS[type],
    maxAttempts: 1,
    feedback: {},
    jump: {},
  };
}

/** The next unused choice ID: a, b, c ... then c27, c28. */
export function nextChoiceId(used: string[]): string {
  for (const letter of "abcdefghijklmnopqrstuvwxyz") if (!used.includes(letter)) return letter;
  let n = used.length + 1;
  while (used.includes(`c${n}`)) n++;
  return `c${n}`;
}
