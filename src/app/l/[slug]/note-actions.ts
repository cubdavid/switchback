"use server";

import { after } from "next/server";
import { syncLessonWork } from "@/server/lti";
import * as notes from "@/server/notes";
import * as play from "@/server/play";

// Server actions for class notes on the learner page. Each one re-checks the lesson and the
// learner. `token` is the fallback for browsers that block the cookie inside an iframe.

const ENDED = { ok: false as const, error: "Your session ended. Reload the page to continue." };
const id = (value: unknown) => String(value ?? "").slice(0, 100);

async function context(slug: string, token?: string | null) {
  const lesson = await play.getPlayableLesson(String(slug).slice(0, 100));
  if (!lesson || lesson.kind !== "VIDEO") return null;
  const learner = await play.resolveLearner(token);
  return learner ? { lesson, learner } : null;
}

/** New points reach the stored attempt and the LMS after the response is sent. */
function scoreChanged(lessonId: string, learner: { id: string; isPreview?: boolean }) {
  after(async () => {
    const scored = await notes.refreshScores(lessonId, learner.id).catch(() => false);
    if (scored && !learner.isPreview) await syncLessonWork(lessonId, [learner.id]).catch(() => undefined);
  });
}

export async function loadNotes(slug: string, token?: string | null): Promise<notes.NotesState | null> {
  const ctx = await context(slug, token);
  return ctx ? notes.notesState(ctx.lesson, ctx.learner) : null;
}

export async function postNote(
  slug: string,
  input: { clipPosition: number; timeSec: number; kind: string; body: string; parentId?: string | null },
  token?: string | null,
): Promise<notes.NotesResult> {
  const ctx = await context(slug, token);
  if (!ctx) return ENDED;
  const result = await notes.postNote(ctx.lesson, ctx.learner, {
    clipPosition: Number(input?.clipPosition),
    timeSec: Number(input?.timeSec),
    kind: String(input?.kind ?? "NOTE"),
    body: String(input?.body ?? ""),
    parentId: input?.parentId ? id(input.parentId) : null,
  });
  if (result.ok) scoreChanged(ctx.lesson.id, ctx.learner);
  return result;
}

export async function voteNote(
  slug: string,
  noteId: string,
  on: boolean,
  token?: string | null,
): Promise<notes.NotesResult> {
  const ctx = await context(slug, token);
  if (!ctx) return ENDED;
  return notes.voteNote(ctx.lesson, ctx.learner, id(noteId), on === true);
}

export async function deleteNote(
  slug: string,
  noteId: string,
  token?: string | null,
): Promise<notes.NotesResult> {
  const ctx = await context(slug, token);
  if (!ctx) return ENDED;
  const result = await notes.deleteOwnNote(ctx.lesson, ctx.learner, id(noteId));
  if (result.ok) scoreChanged(ctx.lesson.id, ctx.learner);
  return result;
}

export async function chooseGroup(
  slug: string,
  groupId: string,
  token?: string | null,
): Promise<notes.NotesResult> {
  const ctx = await context(slug, token);
  if (!ctx) return ENDED;
  return notes.chooseGroup(ctx.lesson, ctx.learner, id(groupId));
}
