"use server";

import { after } from "next/server";
import { z } from "zod";
import type { DiscussionView, PollResults, SessionState, SubmitResult } from "@/lib/player/types";
import type { TranscriptTrack } from "@/lib/player/transcript";
import { syncLessonWork } from "@/server/lti";
import * as play from "@/server/play";
import { hitByAddress } from "@/server/rate-limit";
import { questionsOpenFor } from "@/server/trail-play";

// Server actions for the lesson player. Each one re-checks the lesson and the learner.
// `token` is the fallback for browsers that block the cookie inside an iframe.

const joinSchema = z.object({
  name: z
    .string()
    .transform((n) => n.replaceAll("\u0000", "").trim())
    .pipe(z.string().min(1, "Enter your name.").max(120)),
  email: z
    .email("Enter a valid email address.")
    .max(254)
    .transform((e) => e.toLowerCase()),
});

/** Captions for the caption line and the transcript. Public for a lesson the visitor may open. */
export async function loadTranscript(slug: string): Promise<TranscriptTrack[]> {
  return play.getTranscript(String(slug).slice(0, 100));
}

async function context(slug: string, token?: string | null) {
  const lesson = await play.getPlayableLesson(String(slug));
  if (!lesson) return null;
  const learner = await play.resolveLearner(token);
  if (!learner) return null;
  // The questions of a Trail section follow the Trail's locks.
  if (lesson.kind === "QUESTIONS" && !(await questionsOpenFor(lesson.id, learner))) return null;
  return { lesson, learner };
}

export type JoinResult = { ok: true; token: string; session: SessionState } | { ok: false; error: string };

export async function joinLesson(slug: string, input: { name: string; email: string }): Promise<JoinResult> {
  const lesson = await play.getPlayableLesson(String(slug));
  // Learners join a Trail on the Trail page, never through one of its question sets.
  if (!lesson || lesson.kind !== "VIDEO") return { ok: false, error: "This lesson is not available." };
  const parsed = joinSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check your name and email." };
  const limited = await hitByAddress("join");
  if (!limited.ok) return limited;
  const { learner, token } = await play.createLearner(parsed.data.name, parsed.data.email);
  return { ok: true, token, session: await play.startOrResume(lesson, learner) };
}

/** "Not you?": forget the learner on this browser. Nothing is deleted from the gradebook. */
export async function leaveLesson(): Promise<void> {
  await play.forgetLearner();
}

export async function startLesson(slug: string, token?: string | null): Promise<SessionState | null> {
  const ctx = await context(slug, token);
  return ctx ? play.startOrResume(ctx.lesson, ctx.learner) : null;
}

export async function submitAnswer(
  slug: string,
  interactionId: string,
  answer: unknown,
  token?: string | null,
): Promise<SubmitResult> {
  const ctx = await context(slug, token);
  if (!ctx) return { ok: false, error: "Your session ended. Reload the page to continue." };
  return play.submit(ctx.lesson, ctx.learner, String(interactionId), answer);
}

const progressSchema = z.object({
  clipPosition: z.number().int().min(0),
  positionSec: z.number(),
  furthestSec: z.number(),
  seconds: z.number(),
});

export async function saveProgress(
  slug: string,
  input: play.ProgressInput,
  token?: string | null,
): Promise<void> {
  const parsed = progressSchema.safeParse(input);
  const ctx = parsed.success ? await context(slug, token) : null;
  if (ctx && parsed.success) await play.saveProgress(ctx.lesson, ctx.learner, parsed.data);
}

export async function completeLesson(slug: string, token?: string | null): Promise<SessionState | null> {
  const ctx = await context(slug, token);
  if (!ctx) return null;
  const session = await play.complete(ctx.lesson, ctx.learner);
  // A learner who came from the LMS gets the score in its gradebook. The page does not wait.
  const { lesson, learner } = ctx;
  if (!learner.isPreview) after(() => syncLessonWork(lesson.id, [learner.id]).catch(() => undefined));
  return session;
}

export async function retakeLesson(slug: string, token?: string | null): Promise<SessionState | null> {
  const ctx = await context(slug, token);
  return ctx ? play.retake(ctx.lesson, ctx.learner) : null;
}

export async function getPollResults(
  slug: string,
  interactionId: string,
  token?: string | null,
): Promise<PollResults> {
  const ctx = await context(slug, token);
  return ctx ? play.pollResults(ctx.lesson, ctx.learner, String(interactionId)) : null;
}

export async function getDiscussion(
  slug: string,
  interactionId: string,
  token?: string | null,
): Promise<DiscussionView | null> {
  const ctx = await context(slug, token);
  return ctx ? play.discussion(ctx.lesson, ctx.learner, String(interactionId)) : null;
}

export async function postToDiscussion(
  slug: string,
  interactionId: string,
  body: string,
  parentId: string | null,
  token?: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const ctx = await context(slug, token);
  if (!ctx) return { ok: false, error: "Your session ended. Reload the page to continue." };
  return play.addPost(
    ctx.lesson,
    ctx.learner,
    String(interactionId),
    String(body ?? "").replaceAll("\u0000", ""),
    parentId ? String(parentId) : null,
  );
}
