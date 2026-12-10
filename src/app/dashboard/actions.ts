"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentInstructor } from "@/auth";
import type { InteractionDraft } from "@/lib/editor/defaults";
import type { LessonResult } from "@/lib/editor/types";
import type { GradebookResult } from "@/lib/gradebook/types";
import * as editor from "@/server/editor";
import * as gradebook from "@/server/gradebook";
import { signInLearner } from "@/server/play";

// Server actions for the dashboard and the lesson editor. Each one checks the instructor
// session first. Ownership is checked again inside src/server/editor.ts.

type Simple = { ok: true } | { ok: false; error: string };
const SIGNED_OUT = { ok: false as const, error: "You are signed out. Sign in again to continue." };

const text = (value: unknown, max = 5000) => String(value ?? "").slice(0, max);
const idOrNull = (value: unknown) => (value ? text(value, 100) : null);

async function appHost(): Promise<string | null> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  return host ? host.split(":")[0] : null;
}

// ---------- Dashboard ----------

export async function createFolder(name: string): Promise<Simple> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await editor.createFolder(me, text(name, 200));
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function renameFolder(folderId: string, name: string): Promise<Simple> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await editor.renameFolder(me, text(folderId, 100), text(name, 200));
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function deleteFolder(folderId: string): Promise<Simple> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await editor.deleteFolder(me, text(folderId, 100));
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function moveLesson(lessonId: string, folderId: string | null): Promise<Simple> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await editor.moveLesson(me, text(lessonId, 100), idOrNull(folderId));
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function createLesson(input: {
  title: string;
  videoUrl: string;
  folderId: string | null;
}): Promise<{ ok: false; error: string }> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await editor.createLesson(me, {
    title: text(input?.title, 500),
    videoUrl: text(input?.videoUrl, 500),
    folderId: idOrNull(input?.folderId),
  });
  if (!result.ok) return result;
  revalidatePath("/dashboard", "layout");
  redirect(`/dashboard/lessons/${result.id}`);
}

export async function copyLesson(lessonId: string): Promise<Simple> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await editor.copyLesson(me, text(lessonId, 100));
  if (!result.ok) return result;
  revalidatePath("/dashboard", "layout");
  return { ok: true };
}

export async function removeLesson(lessonId: string): Promise<Simple> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await editor.removeLesson(me, text(lessonId, 100));
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

/** Signs this browser in as the instructor's preview learner and opens the lesson. */
export async function previewLesson(lessonId: string): Promise<{ ok: false; error: string }> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await editor.preparePreview(me, text(lessonId, 100));
  if (!result.ok) return result;
  await signInLearner(result.learnerId);
  redirect(`/l/${result.shareSlug}`);
}

export async function acceptCopy(token: string): Promise<{ ok: false; error: string }> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await editor.acceptCopy(me, text(token, 200));
  if (!result.ok) return result;
  revalidatePath("/dashboard", "layout");
  redirect(`/dashboard/lessons/${result.id}`);
}

// ---------- Editor ----------

export async function saveLesson(lessonId: string, input: unknown): Promise<LessonResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await editor.saveLesson(me, text(lessonId, 100), input);
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function setStatus(lessonId: string, status: "DRAFT" | "PUBLISHED"): Promise<LessonResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await editor.setStatus(
    me,
    text(lessonId, 100),
    status === "PUBLISHED" ? "PUBLISHED" : "DRAFT",
  );
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function setCopyLink(lessonId: string, enabled: boolean): Promise<LessonResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return editor.setCopyLink(me, text(lessonId, 100), enabled === true);
}

export async function addClip(lessonId: string, videoUrl: string): Promise<LessonResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return editor.addClip(me, text(lessonId, 100), text(videoUrl, 500));
}

export async function saveClip(lessonId: string, clipId: string, input: unknown): Promise<LessonResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return editor.saveClip(me, text(lessonId, 100), text(clipId, 100), input);
}

export async function setClipDuration(
  lessonId: string,
  clipId: string,
  durationSec: number,
): Promise<Simple> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return editor.setClipDuration(me, text(lessonId, 100), text(clipId, 100), Number(durationSec));
}

export async function moveClip(lessonId: string, clipId: string, direction: -1 | 1): Promise<LessonResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return editor.moveClip(me, text(lessonId, 100), text(clipId, 100), direction === -1 ? -1 : 1);
}

export async function removeClip(lessonId: string, clipId: string): Promise<LessonResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return editor.removeClip(me, text(lessonId, 100), text(clipId, 100));
}

export async function saveInteraction(
  lessonId: string,
  draft: InteractionDraft,
): Promise<LessonResult & { savedId?: string }> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await editor.saveInteraction(me, text(lessonId, 100), draft, await appHost());
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function moveInteraction(
  lessonId: string,
  interactionId: string,
  timeSec: number,
): Promise<LessonResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return editor.moveInteraction(me, text(lessonId, 100), text(interactionId, 100), Number(timeSec));
}

export async function moveQuestion(
  lessonId: string,
  interactionId: string,
  direction: -1 | 1,
): Promise<LessonResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return editor.moveQuestion(me, text(lessonId, 100), text(interactionId, 100), direction === -1 ? -1 : 1);
}

export async function removeInteraction(lessonId: string, interactionId: string): Promise<LessonResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await editor.removeInteraction(me, text(lessonId, 100), text(interactionId, 100));
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function addCaptions(
  lessonId: string,
  clipId: string,
  input: { text: string; label: string; language: string },
): Promise<LessonResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return editor.addCaptions(me, text(lessonId, 100), text(clipId, 100), {
    text: text(input?.text, 3_000_000),
    label: text(input?.label, 100),
    language: text(input?.language, 20),
  });
}

export async function removeCaptions(lessonId: string, trackId: string): Promise<LessonResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return editor.removeCaptions(me, text(lessonId, 100), text(trackId, 100));
}

/** Renders rich text the way learners will see it (sanitized, with math). */
export async function previewRichText(html: string): Promise<string> {
  const me = await currentInstructor();
  if (!me) return "";
  const { renderRichText } = await import("@/lib/richtext");
  return renderRichText(text(html, 20000));
}

// ---------- Gradebook ----------

export async function gradeResponse(
  lessonId: string,
  responseId: string,
  input: { score: number | null; comment: string },
): Promise<GradebookResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const score = input?.score === null || input?.score === undefined ? null : Number(input.score);
  return gradebook.gradeResponse(me, text(lessonId, 100), text(responseId, 100), {
    score,
    comment: text(input?.comment, 6000),
  });
}

export async function gradeAllUngraded(
  lessonId: string,
  interactionId: string,
  score: number,
): Promise<GradebookResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return gradebook.gradeAllUngraded(me, text(lessonId, 100), text(interactionId, 100), Number(score));
}
