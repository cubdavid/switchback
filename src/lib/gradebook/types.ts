import type { InteractionTypeName } from "@/lib/interactions/schema";

// What the gradebook screens receive. Instructor-only.

export type GbInteraction = {
  id: string;
  type: InteractionTypeName;
  /** Plain text of the prompt, for table cells and CSV headers */
  promptText: string;
  /** Sanitized, math-rendered prompt for display */
  promptHtml: string;
  points: number;
  timeSec: number;
  /** 0-based index of the video part */
  clipIndex: number;
};

export type GbResponse = {
  id: string;
  interactionId: string;
  tries: number;
  /** The learner's latest answer in plain words */
  answerText: string;
  autoScore: number | null;
  manualScore: number | null;
  comment: string;
  /** ISO time of the last manual grade, or null */
  gradedAt: string | null;
};

export type GbAttempt = {
  id: string;
  /** 1-based order among this learner's attempts, oldest first */
  order: number;
  completed: boolean;
  startedAt: string;
  completedAt: string | null;
  timeSpentSec: number;
  score: number;
  maxScore: number;
  /** Class notes participation points inside the score */
  notesScore: number;
  /** Free responses answered and not yet graded */
  ungraded: number;
  responses: GbResponse[];
};

export type GbLearner = {
  /** Stable key: the email in lower case, or the learner ID when there is no email */
  key: string;
  name: string;
  email: string | null;
  /** How many separate sign-ins (browsers) used this email */
  signIns: number;
  /** Oldest first. The last one is the grade of record. */
  attempts: GbAttempt[];
};

export type ChoiceCount = { label: string; count: number; correct: boolean | null };

export type GbStat = {
  interactionId: string;
  answered: number;
  /** Average share of the points earned, 0 to 1. null when nothing is scored yet. */
  average: number | null;
  /** Learners who earned every point */
  fullCredit: number;
  /** Filled for Multiple Choice, Check All and Poll */
  choices: ChoiceCount[];
};

export type Gradebook = {
  lessonId: string;
  /** Set when the lesson holds the questions of a Trail section */
  trail: { id: string; title: string } | null;
  title: string;
  shareSlug: string;
  maxScore: number;
  /** Points class notes add to the total. 0 when notes carry no points. */
  notesMaxScore: number;
  interactions: GbInteraction[];
  learners: GbLearner[];
  stats: GbStat[];
};

export type GradebookResult = { ok: true; gradebook: Gradebook } | { ok: false; error: string };
