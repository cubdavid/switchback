import { htmlToText } from "@/lib/html-text";
import { configSchemas, type InteractionTypeName } from "@/lib/interactions/schema";
import { answerSchemas, roundScore } from "@/lib/player/grading";
import type { ChoiceCount, GbAttempt, GbInteraction, GbLearner, GbResponse, GbStat } from "./types";

/** The points a response counts for. A manual score always wins over the automatic one. */
export function responseScore(r: { autoScore: number | null; manualScore: number | null }): number | null {
  return r.manualScore ?? r.autoScore;
}

/** A scored free response that the learner answered and the instructor has not graded. */
export function needsGrading(
  interaction: { type: InteractionTypeName; points: number },
  r: { manualScore: number | null },
): boolean {
  return interaction.type === "FREE_RESPONSE" && interaction.points > 0 && r.manualScore === null;
}

/** Score, points possible and ungraded count for one attempt. Archived interactions are left out. */
export function attemptTotals(
  interactions: Pick<GbInteraction, "id" | "type" | "points">[],
  responses: Pick<GbResponse, "interactionId" | "autoScore" | "manualScore">[],
  /** Points from outside the questions: class notes participation */
  extra: { score: number; maxScore: number } = { score: 0, maxScore: 0 },
): { score: number; maxScore: number; ungraded: number } {
  const live = new Map(interactions.map((i) => [i.id, i]));
  let score = 0;
  let ungraded = 0;
  for (const r of responses) {
    const interaction = live.get(r.interactionId);
    if (!interaction) continue;
    score += responseScore(r) ?? 0;
    if (needsGrading(interaction, r)) ungraded++;
  }
  return {
    score: roundScore(score + extra.score),
    maxScore: roundScore(interactions.reduce((sum, i) => sum + i.points, 0) + extra.maxScore),
    ungraded,
  };
}

type Choice = { id: string; html: string; correct?: boolean };

function choicesOf(type: InteractionTypeName, config: unknown): Choice[] {
  if (type !== "MULTIPLE_CHOICE" && type !== "CHECK_ALL" && type !== "POLL") return [];
  const parsed = configSchemas[type].safeParse(config);
  return parsed.success ? parsed.data.choices : [];
}

/** A learner's stored answer in plain words, for the gradebook and CSV files. */
export function describeAnswer(type: InteractionTypeName, config: unknown, answer: unknown): string {
  const label = (id: string) => {
    const choice = choicesOf(type, config).find((c) => c.id === id);
    return choice ? htmlToText(choice.html) : "(removed choice)";
  };
  switch (type) {
    case "MULTIPLE_CHOICE":
    case "POLL": {
      const parsed = answerSchemas[type].safeParse(answer);
      return parsed.success ? label(parsed.data.choiceId) : "";
    }
    case "CHECK_ALL": {
      const parsed = answerSchemas.CHECK_ALL.safeParse(answer);
      return parsed.success ? parsed.data.choiceIds.map(label).join("; ") : "";
    }
    case "FILL_BLANK": {
      const parsed = answerSchemas.FILL_BLANK.safeParse(answer);
      if (!parsed.success) return "";
      const config_ = configSchemas.FILL_BLANK.safeParse(config);
      const order = config_.success ? config_.data.blanks.map((b) => b.id) : Object.keys(parsed.data.blanks);
      return order.map((id) => parsed.data.blanks[id]?.trim() || "(blank)").join("; ");
    }
    case "FREE_RESPONSE": {
      const parsed = answerSchemas.FREE_RESPONSE.safeParse(answer);
      return parsed.success ? parsed.data.text : "";
    }
    case "DISCUSSION":
      return "Took part";
    default:
      return "Viewed";
  }
}

export type RawAttempt = Omit<GbAttempt, "order"> & {
  learnerId: string;
  learnerName: string;
  learnerEmail: string | null;
};

/**
 * Groups attempts into one row per person. People are matched by email, because a learner who
 * opens the share link in a new browser gets a new learner record. See countedAttempt for the
 * grade of record.
 */
export function groupLearners(attempts: RawAttempt[]): GbLearner[] {
  const groups = new Map<string, { rows: RawAttempt[]; ids: Set<string> }>();
  for (const attempt of attempts) {
    const key = attempt.learnerEmail?.trim().toLowerCase() || `id:${attempt.learnerId}`;
    const group = groups.get(key) ?? { rows: [], ids: new Set<string>() };
    group.rows.push(attempt);
    group.ids.add(attempt.learnerId);
    groups.set(key, group);
  }
  const learners: GbLearner[] = [];
  for (const [key, group] of groups) {
    const rows = [...group.rows].sort(
      (a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id),
    );
    const latest = rows[rows.length - 1];
    learners.push({
      key,
      name: latest.learnerName,
      email: latest.learnerEmail,
      signIns: group.ids.size,
      attempts: rows.map((row, index) => ({
        id: row.id,
        order: index + 1,
        completed: row.completed,
        startedAt: row.startedAt,
        completedAt: row.completedAt,
        timeSpentSec: row.timeSpentSec,
        score: row.score,
        maxScore: row.maxScore,
        notesScore: row.notesScore,
        ungraded: row.ungraded,
        responses: row.responses,
      })),
    });
  }
  return learners.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/**
 * The attempt that counts for a learner: the newest completed one. An attempt still in progress
 * counts only when nothing is completed. So a retake replaces the score once it is finished, and
 * a second sign-in with the same email cannot wipe a finished score by merely starting.
 */
export function countedAttempt(learner: GbLearner): GbAttempt {
  const completed = learner.attempts.filter((a) => a.completed);
  return completed[completed.length - 1] ?? learner.attempts[learner.attempts.length - 1];
}

type RawAnswer = {
  interactionId: string;
  answer: unknown;
  autoScore: number | null;
  manualScore: number | null;
};

/** Per-question numbers across each learner's counted attempt. */
export function questionStats(
  interactions: (Pick<GbInteraction, "id" | "type" | "points"> & { config: unknown })[],
  answers: RawAnswer[],
): GbStat[] {
  return interactions.map((interaction) => {
    const mine = answers.filter((a) => a.interactionId === interaction.id);
    const scored = interaction.points > 0 ? mine.filter((a) => responseScore(a) !== null) : [];
    const earned = scored.reduce((sum, a) => sum + (responseScore(a) ?? 0), 0);
    const choices: ChoiceCount[] = choicesOf(interaction.type, interaction.config).map((choice) => ({
      label: htmlToText(choice.html),
      correct: interaction.type === "POLL" ? null : choice.correct === true,
      count: mine.filter((a) => {
        if (interaction.type === "CHECK_ALL") {
          const parsed = answerSchemas.CHECK_ALL.safeParse(a.answer);
          return parsed.success && parsed.data.choiceIds.includes(choice.id);
        }
        const parsed = answerSchemas.MULTIPLE_CHOICE.safeParse(a.answer);
        return parsed.success && parsed.data.choiceId === choice.id;
      }).length,
    }));
    return {
      interactionId: interaction.id,
      answered: mine.length,
      average: scored.length ? earned / (scored.length * interaction.points) : null,
      fullCredit: scored.filter((a) => (responseScore(a) ?? 0) >= interaction.points).length,
      choices,
    };
  });
}

/** "62%" or a dash when there is nothing to divide. */
export function percentText(score: number, maxScore: number): string {
  return maxScore > 0 ? `${Math.round((score / maxScore) * 100)}%` : "–";
}
