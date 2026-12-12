import "server-only";
import { Prisma } from "@prisma/client";
import { cookies } from "next/headers";
import { currentInstructor } from "@/auth";
import { db } from "@/lib/db";
import {
  feedbackSchema,
  type InteractionTypeName,
  jumpSchema,
  parseInteractionConfig,
} from "@/lib/interactions/schema";
import {
  LEARNER_COOKIE,
  LEARNER_COOKIE_MAX_AGE,
  signLearnerToken,
  verifyLearnerToken,
} from "@/lib/learner-session";
import { parseLessonSettings } from "@/lib/lesson/settings";
import {
  attemptsLeft,
  bestScore,
  canRetry,
  canSubmit,
  outcomeOf,
  responseState,
} from "@/lib/player/attempts";
import type { SkipSegment } from "@/lib/player/engine";
import { answerSchemas, AUTO_GRADED, gradeAnswer, pointsEarned, roundScore } from "@/lib/player/grading";
import { resolveJump, validJump } from "@/lib/player/jumps";
import { participationScorer } from "@/server/notes-score";
import { hit } from "@/server/rate-limit";
import { toPublicBody } from "@/lib/player/public";
import type {
  AttemptView,
  DiscussionView,
  LessonView,
  PollResults,
  ResponseView,
  SessionState,
  SubmitResult,
  Visitor,
} from "@/lib/player/types";
import { groupTracks, playableCues, type TranscriptTrack } from "@/lib/player/transcript";
import { renderRichText } from "@/lib/richtext";
import { cuesSchema } from "@/lib/captions";

// Server side of the lesson player. Everything here checks that the learner owns the attempt
// and that the interaction belongs to the lesson. Correct answers never leave this module.

const lessonInclude = {
  clips: { orderBy: { position: "asc" }, include: { _count: { select: { captionTracks: true } } } },
  interactions: {
    where: { archivedAt: null },
    orderBy: [{ timeSec: "asc" }, { position: "asc" }],
  },
} satisfies Prisma.LessonInclude;

type PlayableLesson = Prisma.LessonGetPayload<{ include: typeof lessonInclude }>;
type Learner = { id: string; name: string; isPreview?: boolean; ltiUserId?: string | null };

/**
 * A lesson learners may open: a published video lesson, or the questions of a section in a
 * published Trail. The signed-in instructor who owns the lesson may always open it.
 */
export async function getPlayableLesson(slug: string): Promise<PlayableLesson | null> {
  const lesson = await db.lesson.findUnique({ where: { shareSlug: slug }, include: lessonInclude });
  if (!lesson || lesson.archivedAt) return null;
  return (await mayPlay(lesson)) ? lesson : null;
}

export async function getPlayableLessonById(id: string): Promise<PlayableLesson | null> {
  const lesson = await db.lesson.findUnique({ where: { id }, include: lessonInclude });
  if (!lesson || lesson.archivedAt) return null;
  return (await mayPlay(lesson)) ? lesson : null;
}

async function mayPlay(lesson: PlayableLesson): Promise<boolean> {
  if (lesson.kind === "VIDEO" && lesson.status === "PUBLISHED") return true;
  if (lesson.kind === "QUESTIONS") {
    const live = await db.trailLeg.count({ where: { lessonId: lesson.id, trail: { status: "PUBLISHED" } } });
    if (live > 0) return true;
  }
  const instructor = await currentInstructor();
  return instructor?.id === lesson.ownerId;
}

/**
 * The captions of a lesson the visitor may open, grouped by language. Empty when the instructor
 * turned both captions and the transcript off. Cues outside the trim or inside a skipped
 * segment are left out, because learners never hear them.
 */
export async function getTranscript(slug: string): Promise<TranscriptTrack[]> {
  const lesson = await getPlayableLesson(slug);
  if (!lesson || lesson.kind !== "VIDEO") return [];
  const settings = parseLessonSettings(lesson.settings);
  if (!settings.showCaptions && !settings.showTranscript) return [];
  const rows = await db.captionTrack.findMany({
    where: { clipId: { in: lesson.clips.map((c) => c.id) } },
    orderBy: { id: "asc" },
    select: { clipId: true, language: true, label: true, cues: true },
  });
  return groupTracks(
    rows.flatMap((row) => {
      const clip = lesson.clips.find((c) => c.id === row.clipId);
      const cues = cuesSchema.safeParse(row.cues);
      if (!clip || !cues.success) return [];
      const playable = playableCues(cues.data, {
        startSec: clip.startSec,
        endSec: clip.endSec,
        skipSegments: parseSkips(clip.skipSegments),
      });
      return [{ clipPosition: clip.position, language: row.language, label: row.label, cues: playable }];
    }),
  );
}

function parseSkips(value: unknown): SkipSegment[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (s): s is SkipSegment =>
      typeof s === "object" && s !== null && typeof s.startSec === "number" && typeof s.endSec === "number",
  );
}

function clipPositionOf(lesson: PlayableLesson, clipId: string | null): number {
  return lesson.clips.find((c) => c.id === clipId)?.position ?? 0;
}

export function toLessonView(lesson: PlayableLesson): LessonView {
  return {
    slug: lesson.shareSlug,
    title: lesson.title,
    description: lesson.description,
    settings: parseLessonSettings(lesson.settings),
    clips: lesson.clips.map((c) => ({
      position: c.position,
      provider: c.provider,
      videoRef: c.videoRef,
      title: c.title,
      startSec: c.startSec,
      endSec: c.endSec,
      durationSec: c.durationSec,
      skipSegments: parseSkips(c.skipSegments),
    })),
    hasCaptions: lesson.clips.some((c) => c._count.captionTracks > 0),
    outline: lesson.interactions
      .map((i) => ({
        id: i.id,
        clipPosition: clipPositionOf(lesson, i.clipId),
        timeSec: i.timeSec,
        type: i.type,
        points: i.points,
      }))
      .sort((a, b) => a.clipPosition - b.clipPosition || a.timeSec - b.timeSec),
  };
}

// ---------- Learner identity ----------

/** Finds the learner from the cookie, or from the token the browser kept as a fallback. */
export async function resolveLearner(token?: string | null): Promise<Learner | null> {
  const jar = await cookies();
  const id = (await verifyLearnerToken(jar.get(LEARNER_COOKIE)?.value)) ?? (await verifyLearnerToken(token));
  if (!id) return null;
  return db.learner.findUnique({
    where: { id },
    select: { id: true, name: true, isPreview: true, ltiUserId: true },
  });
}

/** Creates a share-link learner and signs them in. Returns the token for the fallback path. */
export async function createLearner(
  name: string,
  /** null for a learner who arrives through a SCORM package: the LMS gives a name and no email */
  email: string | null,
): Promise<{ learner: Learner; token: string }> {
  const learner = await db.learner.create({
    data: { name, email },
    select: { id: true, name: true, isPreview: true },
  });
  const token = await signLearnerToken(learner.id);
  (await cookies()).set(LEARNER_COOKIE, token, { ...cookieOptions(), maxAge: LEARNER_COOKIE_MAX_AGE });
  return { learner, token };
}

function cookieOptions() {
  // The plain-http cookie is for local test runs only. It can never apply on Vercel.
  const testRun = process.env.E2E_TEST_HOOKS === "1" && !process.env.VERCEL;
  const production = process.env.NODE_ENV === "production" && !testRun;
  return {
    httpOnly: true,
    path: "/",
    // Inside the Canvas iframe the cookie is third-party: it needs None, Secure and Partitioned.
    ...(production
      ? ({ sameSite: "none", secure: true, partitioned: true } as const)
      : ({ sameSite: "lax" } as const)),
  };
}

/** Remembers which LMS student this browser's learner belongs to (a hash, never the raw ID). */
export const SCORM_WHO_COOKIE = "sb_scorm_who";
export async function setScormWho(who: string): Promise<void> {
  (await cookies()).set(SCORM_WHO_COOKIE, who, { ...cookieOptions(), maxAge: LEARNER_COOKIE_MAX_AGE });
}
export async function readScormWho(): Promise<string | null> {
  return (await cookies()).get(SCORM_WHO_COOKIE)?.value ?? null;
}

/** Signs this browser in as an existing learner (used by the instructor preview). */
export async function signInLearner(
  learnerId: string,
  maxAgeSec: number = LEARNER_COOKIE_MAX_AGE,
): Promise<void> {
  const token = await signLearnerToken(learnerId, undefined, maxAgeSec);
  (await cookies()).set(LEARNER_COOKIE, token, { ...cookieOptions(), maxAge: maxAgeSec });
}

/** Signs the learner out of this browser. Their answers and scores stay with the instructor. */
export async function forgetLearner(): Promise<void> {
  (await cookies()).set(LEARNER_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
}

// ---------- Attempts ----------

const attemptInclude = { responses: true } satisfies Prisma.AttemptInclude;
type AttemptRow = Prisma.AttemptGetPayload<{ include: typeof attemptInclude }>;

async function latestAttempt(lessonId: string, learnerId: string): Promise<AttemptRow | null> {
  return db.attempt.findFirst({
    where: { lessonId, learnerId, resourceLinkId: null },
    orderBy: { number: "desc" },
    include: attemptInclude,
  });
}

/** Creates the next attempt. An advisory lock keeps attempt numbers unique per learner and lesson. */
async function createAttempt(lesson: PlayableLesson, learnerId: string): Promise<AttemptRow> {
  const extra = await notesPoints(lesson, learnerId);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`attempt:${lesson.id}:${learnerId}`}))`;
    const last = await tx.attempt.findFirst({
      where: { lessonId: lesson.id, learnerId, resourceLinkId: null },
      orderBy: { number: "desc" },
      select: { number: true, status: true },
    });
    if (last && last.status === "IN_PROGRESS") {
      return tx.attempt.findFirstOrThrow({
        where: { lessonId: lesson.id, learnerId, resourceLinkId: null, number: last.number },
        include: attemptInclude,
      });
    }
    const first = lesson.clips[0];
    return tx.attempt.create({
      data: {
        lessonId: lesson.id,
        learnerId,
        number: (last?.number ?? 0) + 1,
        clipPosition: first?.position ?? 0,
        positionSec: first?.startSec ?? 0,
        furthestSec: first?.startSec ?? 0,
        maxScore: maxScoreOf(lesson, extra),
        score: extra.score,
      },
      include: attemptInclude,
    });
  });
}

type Extra = { score: number; maxScore: number };

/** Class notes participation points for one learner. Zero when notes carry no points. */
async function notesPoints(lesson: PlayableLesson, learnerId: string): Promise<Extra> {
  return (await participationScorer(lesson, [learnerId]))(learnerId);
}

function maxScoreOf(lesson: PlayableLesson, extra: Extra): number {
  return roundScore(lesson.interactions.reduce((sum, i) => sum + i.points, 0) + extra.maxScore);
}

type ResponseRow = AttemptRow["responses"][number];

function totals(lesson: PlayableLesson, responses: ResponseRow[], extra: Extra) {
  const live = new Map(lesson.interactions.map((i) => [i.id, i]));
  let score = 0;
  let pendingPoints = 0;
  for (const r of responses) {
    const interaction = live.get(r.interactionId);
    if (!interaction) continue;
    score += r.manualScore ?? r.autoScore ?? 0;
    if (interaction.type === "FREE_RESPONSE" && r.manualScore === null) pendingPoints += interaction.points;
  }
  return {
    score: roundScore(score + extra.score),
    maxScore: maxScoreOf(lesson, extra),
    pendingPoints: roundScore(pendingPoints),
  };
}

function toResponseView(
  interaction: PlayableLesson["interactions"][number],
  row: ResponseRow,
  attemptOpen: boolean,
): ResponseView {
  const score = row.manualScore ?? row.autoScore;
  return {
    tries: row.tries,
    attemptsLeft: AUTO_GRADED.includes(interaction.type)
      ? attemptsLeft(row.tries, interaction.maxAttempts)
      : 0,
    score,
    state:
      interaction.type === "FREE_RESPONSE" && row.manualScore !== null
        ? "done"
        : responseState(interaction.type, row.autoScore, interaction.points),
    canRetry:
      attemptOpen &&
      canRetry(interaction.type, row.tries, interaction.maxAttempts, row.autoScore, interaction.points),
    answer: row.answer,
    comment: row.graderComment,
  };
}

async function toSession(
  lesson: PlayableLesson,
  learner: Learner,
  attempt: AttemptRow,
): Promise<SessionState> {
  const extra = await notesPoints(lesson, learner.id);
  const open = attempt.status === "IN_PROGRESS";
  const byId = new Map(lesson.interactions.map((i) => [i.id, i]));
  const responses: Record<string, ResponseView> = {};
  for (const row of attempt.responses) {
    const interaction = byId.get(row.interactionId);
    if (interaction) responses[row.interactionId] = toResponseView(interaction, row, open);
  }
  const view: AttemptView = {
    id: attempt.id,
    number: attempt.number,
    completed: !open,
    clipPosition: attempt.clipPosition,
    positionSec: attempt.positionSec,
    furthestSec: attempt.furthestSec,
    ...totals(lesson, attempt.responses, extra),
  };
  return {
    learnerName: learner.name,
    fromLms: Boolean(learner.ltiUserId),
    attempt: view,
    interactions: lesson.interactions.map((i) => ({
      id: i.id,
      clipPosition: clipPositionOf(lesson, i.clipId),
      timeSec: i.timeSec,
      position: i.position,
      type: i.type,
      promptHtml: renderRichText(i.prompt),
      points: i.points,
      maxAttempts: i.maxAttempts,
      body: toPublicBody(i.type, i.config, `${attempt.id}:${i.id}`),
    })),
    responses,
    canRetake: !open && parseLessonSettings(lesson.settings).allowRetakes,
  };
}

/** What the lesson page shows first: a join form, a start button, or the lesson in progress. */
export async function getVisitor(lesson: PlayableLesson): Promise<Visitor> {
  const learner = await resolveLearner();
  if (!learner) return { kind: "new" };
  const attempt = await latestAttempt(lesson.id, learner.id);
  if (!attempt) return { kind: "returning", learnerName: learner.name, fromLms: Boolean(learner.ltiUserId) };
  return { kind: "active", session: await toSession(lesson, learner, attempt) };
}

export async function startOrResume(lesson: PlayableLesson, learner: Learner): Promise<SessionState> {
  const attempt = (await latestAttempt(lesson.id, learner.id)) ?? (await createAttempt(lesson, learner.id));
  return await toSession(lesson, learner, attempt);
}

async function openAttempt(lesson: PlayableLesson, learner: Learner): Promise<AttemptRow | null> {
  const attempt = await latestAttempt(lesson.id, learner.id);
  return attempt && attempt.status === "IN_PROGRESS" ? attempt : null;
}

// ---------- Answers ----------

export async function submit(
  lesson: PlayableLesson,
  learner: Learner,
  interactionId: string,
  rawAnswer: unknown,
): Promise<SubmitResult> {
  const interaction = lesson.interactions.find((i) => i.id === interactionId);
  if (!interaction) return { ok: false, error: "This question is no longer part of the lesson." };
  const type: InteractionTypeName = interaction.type;

  const parsed = answerSchemas[type].safeParse(rawAnswer);
  if (!parsed.success) return { ok: false, error: "Check your answer and try again." };
  const answer = parsed.data;
  const config = parseInteractionConfig(type, interaction.config);
  const extra = await notesPoints(lesson, learner.id);

  let fraction: number | null;
  try {
    fraction = gradeAnswer(type, config, answer as never).fraction;
  } catch {
    return { ok: false, error: "Check your answer and try again." };
  }
  const earned = fraction === null ? null : pointsEarned(fraction, interaction.points);

  const saved = await db.$transaction(async (tx) => {
    const attempt = await tx.attempt.findFirst({
      where: { lessonId: lesson.id, learnerId: learner.id, resourceLinkId: null },
      orderBy: { number: "desc" },
      select: { id: true, status: true },
    });
    if (!attempt || attempt.status !== "IN_PROGRESS") return { error: "This attempt is finished." } as const;
    // One submission at a time per question, so double clicks cannot beat the attempt limit.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`response:${attempt.id}:${interaction.id}`}))`;
    const existing = await tx.response.findUnique({
      where: { attemptId_interactionId: { attemptId: attempt.id, interactionId: interaction.id } },
    });
    if (!canSubmit(type, existing?.tries ?? 0, interaction.maxAttempts)) {
      return { error: "No attempts left for this question." } as const;
    }
    const autoScore = earned === null ? null : bestScore(existing?.autoScore ?? null, earned);
    const row = await tx.response.upsert({
      where: { attemptId_interactionId: { attemptId: attempt.id, interactionId: interaction.id } },
      create: {
        attemptId: attempt.id,
        interactionId: interaction.id,
        tries: 1,
        answer: answer as Prisma.InputJsonValue,
        autoScore,
      },
      update: { tries: { increment: 1 }, answer: answer as Prisma.InputJsonValue, autoScore },
    });
    const all = await tx.response.findMany({ where: { attemptId: attempt.id } });
    const sums = totals(lesson, all, extra);
    await tx.attempt.update({
      where: { id: attempt.id },
      data: { score: sums.score, maxScore: sums.maxScore },
    });
    return { row, sums } as const;
  });
  if ("error" in saved) return { ok: false, error: saved.error ?? "Something went wrong." };

  // Feedback for this submission: the chosen answer's note, then correct or incorrect, then general.
  const feedback = feedbackSchema.parse(interaction.feedback ?? {});
  const notes: string[] = [];
  if (type === "MULTIPLE_CHOICE" || type === "CHECK_ALL") {
    const picked = new Set(
      type === "MULTIPLE_CHOICE"
        ? [(answer as { choiceId: string }).choiceId]
        : (answer as { choiceIds: string[] }).choiceIds,
    );
    for (const choice of (config as { choices: { id: string; feedback?: string }[] }).choices) {
      if (picked.has(choice.id) && choice.feedback) notes.push(choice.feedback);
    }
  }
  if (fraction !== null) {
    const note = fraction >= 1 ? feedback.correct : feedback.incorrect;
    if (note) notes.push(note);
  }
  if (feedback.general) notes.push(feedback.general);

  const rules = interaction.jump ? jumpSchema.parse(interaction.jump) : null;
  return {
    ok: true,
    response: {
      ...toResponseView(interaction, saved.row, true),
      // A zero-point question has no score to compare, so the retry rule reads this grade.
      ...(interaction.points === 0 && fraction !== null
        ? { canRetry: fraction < 1 && canSubmit(type, saved.row.tries, interaction.maxAttempts) }
        : {}),
    },
    feedbackHtml: notes.map(renderRichText),
    outcome: fraction === null ? responseState(type, null, interaction.points) : outcomeOf(fraction),
    jump: validJump(resolveJump(type, config, rules, answer as never, fraction), lesson.clips.length),
    ...saved.sums,
  };
}

// ---------- Progress ----------

export type ProgressInput = {
  clipPosition: number;
  positionSec: number;
  furthestSec: number;
  seconds: number;
};

export async function saveProgress(
  lesson: PlayableLesson,
  learner: Learner,
  input: ProgressInput,
): Promise<void> {
  const attempt = await openAttempt(lesson, learner);
  if (!attempt) return;
  const clip = lesson.clips.find((c) => c.position === input.clipPosition);
  if (!clip) return;
  const finite = (n: number) => (Number.isFinite(n) ? Math.max(0, n) : 0);
  await db.attempt.update({
    where: { id: attempt.id },
    data: {
      clipPosition: clip.position,
      positionSec: finite(input.positionSec),
      furthestSec: finite(input.furthestSec),
      // The browser reports seconds since its last save. Capped so a bad client cannot inflate time.
      timeSpentSec: { increment: Math.min(60, Math.round(finite(input.seconds))) },
    },
  });
}

export async function complete(lesson: PlayableLesson, learner: Learner): Promise<SessionState | null> {
  const attempt = await openAttempt(lesson, learner);
  if (attempt) {
    const sums = totals(lesson, attempt.responses, await notesPoints(lesson, learner.id));
    await db.attempt.update({
      where: { id: attempt.id },
      data: { status: "COMPLETED", completedAt: new Date(), score: sums.score, maxScore: sums.maxScore },
    });
  }
  const latest = await latestAttempt(lesson.id, learner.id);
  return latest ? await toSession(lesson, learner, latest) : null;
}

/** A retake starts a fresh attempt with a score of zero. Earlier attempts stay in the gradebook. */
export async function retake(lesson: PlayableLesson, learner: Learner): Promise<SessionState | null> {
  if (!parseLessonSettings(lesson.settings).allowRetakes) return null;
  const latest = await latestAttempt(lesson.id, learner.id);
  if (!latest || latest.status !== "COMPLETED") return null;
  return await toSession(lesson, learner, await createAttempt(lesson, learner.id));
}

// ---------- Polls and discussions ----------

async function hasResponded(
  lesson: PlayableLesson,
  learner: Learner,
  interactionId: string,
): Promise<boolean> {
  const count = await db.response.count({
    where: { interactionId, attempt: { lessonId: lesson.id, learnerId: learner.id } },
  });
  return count > 0;
}

export async function pollResults(
  lesson: PlayableLesson,
  learner: Learner,
  interactionId: string,
): Promise<PollResults> {
  const interaction = lesson.interactions.find((i) => i.id === interactionId && i.type === "POLL");
  if (!interaction) return null;
  const config = parseInteractionConfig("POLL", interaction.config);
  // Results show only after the learner has voted, and only when the instructor allows it.
  if (!config.showResults || !(await hasResponded(lesson, learner, interactionId))) return null;
  // A preview vote by the instructor counts only in the instructor's own preview.
  const rows = await db.response.findMany({
    where: { interactionId, ...(learner.isPreview ? {} : { attempt: { learner: { isPreview: false } } }) },
    select: { answer: true },
  });
  const counts: Record<string, number> = Object.fromEntries(config.choices.map((c) => [c.id, 0]));
  let total = 0;
  for (const row of rows) {
    const vote = answerSchemas.POLL.safeParse(row.answer);
    if (vote.success && Object.hasOwn(counts, vote.data.choiceId)) {
      counts[vote.data.choiceId]++;
      total++;
    }
  }
  return { total, counts };
}

export async function discussion(
  lesson: PlayableLesson,
  learner: Learner,
  interactionId: string,
): Promise<DiscussionView | null> {
  const interaction = lesson.interactions.find((i) => i.id === interactionId && i.type === "DISCUSSION");
  if (!interaction) return null;
  const config = parseInteractionConfig("DISCUSSION", interaction.config);
  const rows = await db.discussionPost.findMany({
    where: {
      interactionId,
      hidden: false,
      // Preview posts by the instructor show only in the instructor's own preview.
      ...(learner.isPreview ? {} : { OR: [{ learnerId: null }, { learner: { isPreview: false } }] }),
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      parentId: true,
      body: true,
      createdAt: true,
      learnerId: true,
      learner: { select: { name: true } },
      instructor: { select: { name: true } },
    },
  });
  // A learner whose post was hidden by the instructor has still posted.
  const posted =
    rows.some((r) => r.learnerId === learner.id) ||
    (await db.discussionPost.count({ where: { interactionId, learnerId: learner.id } })) > 0;
  const locked = config.postBeforeSeeingReplies && !posted;
  return {
    locked,
    posts: (locked ? [] : rows).map((r) => ({
      id: r.id,
      parentId: r.parentId,
      authorName: r.learner?.name ?? r.instructor?.name ?? "Instructor",
      isInstructor: !r.learnerId,
      mine: r.learnerId === learner.id,
      body: r.body,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function addPost(
  lesson: PlayableLesson,
  learner: Learner,
  interactionId: string,
  body: string,
  parentId: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const interaction = lesson.interactions.find((i) => i.id === interactionId && i.type === "DISCUSSION");
  if (!interaction) return { ok: false, error: "This discussion is no longer part of the lesson." };
  const text = body.trim();
  if (!text) return { ok: false, error: "Write something before posting." };
  if (text.length > 5000) return { ok: false, error: "Keep posts under 5,000 characters." };
  const limited = await hit("discussionPost", learner.id);
  if (!limited.ok) return limited;
  if (parentId) {
    const parent = await db.discussionPost.findFirst({
      where: { id: parentId, interactionId, hidden: false },
    });
    if (!parent) return { ok: false, error: "The post you replied to is gone." };
    // Replies stay one level deep: a reply to a reply attaches to the same top-level post.
    parentId = parent.parentId ?? parent.id;
  }
  await db.discussionPost.create({ data: { interactionId, learnerId: learner.id, parentId, body: text } });
  return { ok: true };
}
