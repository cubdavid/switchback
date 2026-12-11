import "server-only";
import { after } from "next/server";
import { db } from "@/lib/db";
import { SCORED } from "@/lib/editor/defaults";
import {
  attemptTotals,
  countedAttempt,
  describeAnswer,
  groupLearners,
  questionStats,
  type RawAttempt,
} from "@/lib/gradebook/summary";
import type { Gradebook, GradebookResult } from "@/lib/gradebook/types";
import { htmlToText } from "@/lib/html-text";
import { roundScore } from "@/lib/player/grading";
import { renderRichText } from "@/lib/richtext";
import type { Instructor } from "./editor";
import { syncLessonWork } from "./lti";
import { parseLessonSettings } from "@/lib/lesson/settings";
import { notesScored, participationScore, type Participation } from "@/lib/notes/notes";
import { participationCounts, participationScorer } from "./notes-score";

// Server side of the gradebook. Every function checks that the instructor owns the lesson.
// Preview learners (an instructor trying their own lesson) never appear here.

const GONE = "This lesson no longer exists.";
const fail = (error: string) => ({ ok: false as const, error });
const MAX_COMMENT = 5000;

export async function getGradebook(instructor: Instructor, lessonId: string): Promise<Gradebook | null> {
  const lesson = await db.lesson.findFirst({
    where: { id: lessonId, ownerId: instructor.id, archivedAt: null },
    select: {
      id: true,
      title: true,
      shareSlug: true,
      kind: true,
      settings: true,
      trailLegs: { take: 1, select: { trail: { select: { id: true, title: true } } } },
      clips: { orderBy: { position: "asc" }, select: { id: true } },
      interactions: {
        where: { archivedAt: null },
        select: {
          id: true,
          clipId: true,
          timeSec: true,
          position: true,
          type: true,
          prompt: true,
          config: true,
          points: true,
        },
      },
      attempts: {
        where: { learner: { isPreview: false } },
        orderBy: { startedAt: "asc" },
        select: {
          id: true,
          status: true,
          startedAt: true,
          completedAt: true,
          timeSpentSec: true,
          learner: { select: { id: true, name: true, email: true } },
          responses: {
            select: {
              id: true,
              interactionId: true,
              tries: true,
              answer: true,
              autoScore: true,
              manualScore: true,
              graderComment: true,
              gradedAt: true,
            },
          },
        },
      },
    },
  });
  if (!lesson) return null;

  const clipIndex = new Map(lesson.clips.map((c, index) => [c.id, index]));
  const ordered = [...lesson.interactions].sort(
    (a, b) =>
      (clipIndex.get(a.clipId ?? "") ?? 0) - (clipIndex.get(b.clipId ?? "") ?? 0) ||
      a.timeSec - b.timeSec ||
      a.position - b.position,
  );
  const byId = new Map(ordered.map((i) => [i.id, i]));
  const interactions = ordered.map((i) => ({
    id: i.id,
    type: i.type,
    promptText: htmlToText(i.prompt),
    promptHtml: renderRichText(i.prompt),
    points: i.points,
    timeSec: i.timeSec,
    clipIndex: clipIndex.get(i.clipId ?? "") ?? 0,
  }));

  // One person may hold several sign-ins (same email, another browser). Their posts add up,
  // the same way groupLearners joins their attempts.
  const settings = parseLessonSettings(lesson.settings);
  const personKey = (l: { id: string; email: string | null }) =>
    l.email?.trim().toLowerCase() || `id:${l.id}`;
  const perPerson = new Map<string, Participation>();
  if (notesScored(settings)) {
    const perLearner = await participationCounts(lesson.id);
    const posters = await db.learner.findMany({
      where: { id: { in: [...perLearner.keys()] } },
      select: { id: true, email: true },
    });
    for (const poster of posters) {
      const add = perLearner.get(poster.id)!;
      const sum = perPerson.get(personKey(poster)) ?? { notes: 0, replies: 0 };
      perPerson.set(personKey(poster), { notes: sum.notes + add.notes, replies: sum.replies + add.replies });
    }
  }
  const notes = (l: { id: string; email: string | null }) =>
    participationScore(settings, perPerson.get(personKey(l)));
  const notesMax = notesScored(settings) ? settings.notesPoints : 0;
  const raw: RawAttempt[] = lesson.attempts.map((attempt) => {
    // Answers to removed (archived) interactions stay stored and are left out of the gradebook.
    const responses = attempt.responses.filter((r) => byId.has(r.interactionId));
    return {
      id: attempt.id,
      learnerId: attempt.learner.id,
      learnerName: attempt.learner.name,
      learnerEmail: attempt.learner.email,
      completed: attempt.status === "COMPLETED",
      startedAt: attempt.startedAt.toISOString(),
      completedAt: attempt.completedAt?.toISOString() ?? null,
      timeSpentSec: attempt.timeSpentSec,
      ...attemptTotals(interactions, responses, notes(attempt.learner)),
      notesScore: notes(attempt.learner).score,
      responses: responses.map((r) => {
        const interaction = byId.get(r.interactionId)!;
        return {
          id: r.id,
          interactionId: r.interactionId,
          tries: r.tries,
          answerText: describeAnswer(interaction.type, interaction.config, r.answer),
          autoScore: r.autoScore,
          manualScore: r.manualScore,
          comment: r.graderComment ?? "",
          gradedAt: r.gradedAt?.toISOString() ?? null,
        };
      }),
    };
  });

  const learners = groupLearners(raw);
  // Question numbers come from each learner's counted attempt.
  const counted = new Set(learners.map((l) => countedAttempt(l).id));
  const answers = lesson.attempts
    .filter((a) => counted.has(a.id))
    .flatMap((a) => a.responses.filter((r) => byId.has(r.interactionId)));

  return {
    lessonId: lesson.id,
    trail: lesson.kind === "QUESTIONS" ? (lesson.trailLegs[0]?.trail ?? null) : null,
    title: lesson.title,
    shareSlug: lesson.shareSlug,
    maxScore: roundScore(interactions.reduce((sum, i) => sum + i.points, 0) + notesMax),
    notesMaxScore: notesMax,
    interactions,
    learners,
    stats: questionStats(
      ordered.map((i) => ({ id: i.id, type: i.type, points: i.points, config: i.config })),
      answers,
    ),
  };
}

async function fresh(instructor: Instructor, lessonId: string): Promise<GradebookResult> {
  const gradebook = await getGradebook(instructor, lessonId);
  return gradebook ? { ok: true, gradebook } : fail(GONE);
}

/** Rewrites the stored totals of attempts after a grade changes. */
export async function recompute(lessonId: string, attemptIds: string[]) {
  const lesson = await db.lesson.findUnique({
    where: { id: lessonId },
    select: { id: true, settings: true },
  });
  if (!lesson) return;
  const interactions = await db.interaction.findMany({
    where: { lessonId, archivedAt: null },
    select: { id: true, type: true, points: true },
  });
  const attempts = await db.attempt.findMany({
    where: { id: { in: attemptIds }, lessonId },
    select: {
      id: true,
      learnerId: true,
      responses: { select: { interactionId: true, autoScore: true, manualScore: true } },
    },
  });
  const notes = await participationScorer(lesson, [...new Set(attempts.map((a) => a.learnerId))]);
  for (const attempt of attempts) {
    const totals = attemptTotals(interactions, attempt.responses, notes(attempt.learnerId));
    await db.attempt.update({
      where: { id: attempt.id },
      data: { score: totals.score, maxScore: totals.maxScore },
    });
  }
}

/** A new grade goes to the LMS gradebook of learners who came from the LMS. The page does not wait. */
function resync(lessonId: string, learnerIds: string[]) {
  after(() => syncLessonWork(lessonId, learnerIds).catch(() => undefined));
}

function cleanComment(value: unknown): string | null {
  const text = String(value ?? "")
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, MAX_COMMENT);
  return text || null;
}

/**
 * Sets the instructor's score and comment on one response. A null score clears a manual score,
 * so the automatic score counts again. Scores run from zero to the question's points.
 */
export async function gradeResponse(
  instructor: Instructor,
  lessonId: string,
  responseId: string,
  input: { score: number | null; comment: string },
): Promise<GradebookResult> {
  const response = await db.response.findFirst({
    where: {
      id: responseId,
      attempt: {
        lessonId,
        lesson: { ownerId: instructor.id, archivedAt: null },
        learner: { isPreview: false },
      },
    },
    select: {
      id: true,
      attemptId: true,
      attempt: { select: { learnerId: true } },
      autoScore: true,
      manualScore: true,
      interaction: { select: { type: true, points: true, archivedAt: true } },
    },
  });
  if (!response || response.interaction.archivedAt) return fail("This answer no longer exists.");
  const { type, points } = response.interaction;
  const score = input?.score ?? null;
  if (score !== null) {
    if (!SCORED.includes(type) || points <= 0) return fail("This interaction has no points to give.");
    if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > points) {
      return fail(`Enter a score from 0 to ${points}.`);
    }
  }
  let manualScore = score === null ? null : roundScore(score);
  // A score equal to the automatic one is no override. Storing it would pin the score and hide
  // a better later try by the learner.
  if (type !== "FREE_RESPONSE" && manualScore === (response.autoScore ?? 0)) manualScore = null;
  await db.response.update({
    where: { id: response.id },
    data: {
      manualScore,
      graderComment: cleanComment(input?.comment),
      ...(manualScore !== response.manualScore ? { gradedAt: manualScore === null ? null : new Date() } : {}),
    },
  });
  await recompute(lessonId, [response.attemptId]);
  resync(lessonId, [response.attempt.learnerId]);
  return fresh(instructor, lessonId);
}

/** Gives one score to every ungraded answer to a Free Response question. */
export async function gradeAllUngraded(
  instructor: Instructor,
  lessonId: string,
  interactionId: string,
  score: number,
): Promise<GradebookResult> {
  const interaction = await db.interaction.findFirst({
    where: {
      id: interactionId,
      lessonId,
      archivedAt: null,
      type: "FREE_RESPONSE",
      lesson: { ownerId: instructor.id, archivedAt: null },
    },
    select: { id: true, points: true },
  });
  if (!interaction) return fail("This question no longer exists.");
  if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > interaction.points) {
    return fail(`Enter a score from 0 to ${interaction.points}.`);
  }
  const where = {
    interactionId: interaction.id,
    manualScore: null,
    attempt: { lessonId, learner: { isPreview: false } },
  };
  const targets = await db.response.findMany({
    where,
    select: { attemptId: true, attempt: { select: { learnerId: true } } },
  });
  await db.response.updateMany({ where, data: { manualScore: roundScore(score), gradedAt: new Date() } });
  await recompute(lessonId, [...new Set(targets.map((t) => t.attemptId))]);
  resync(lessonId, [...new Set(targets.map((t) => t.attempt.learnerId))]);
  return fresh(instructor, lessonId);
}
