"use server";

import { after } from "next/server";
import { currentInstructor } from "@/auth";
import { syncLessonWork } from "@/server/lti";
import * as notes from "@/server/notes";

// Server actions for the instructor side of class notes. Each one checks the instructor session
// first. Ownership is checked again inside src/server/notes.ts.

const SIGNED_OUT = { ok: false as const, error: "You are signed out. Sign in again to continue." };
const id = (value: unknown) => String(value ?? "").slice(0, 100);
type Fail = { ok: false; error: string };

/** A hidden or removed note changes the points of its author and of everyone who replied. */
function settle(lessonId: string, result: notes.ModResult): notes.ModResult {
  if (result.ok && result.changedLearnerIds?.length) {
    const learnerIds = result.changedLearnerIds;
    after(async () => {
      const changed = await notes.refreshScores(lessonId, learnerIds).catch(() => []);
      if (changed.length > 0) await syncLessonWork(lessonId, changed).catch(() => undefined);
    });
  }
  return result.ok ? { ok: true, data: result.data } : result;
}

export async function notesData(lessonId: string): Promise<notes.ModResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const data = await notes.moderationData(me, id(lessonId));
  return data ? { ok: true, data } : { ok: false, error: "This lesson no longer exists." };
}

export async function noteHide(lessonId: string, noteId: string, hidden: boolean): Promise<notes.ModResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return settle(id(lessonId), await notes.setNoteHidden(me, id(lessonId), id(noteId), hidden === true));
}

export async function noteRemove(lessonId: string, noteId: string): Promise<notes.ModResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return settle(id(lessonId), await notes.removeNote(me, id(lessonId), id(noteId)));
}

export async function noteReply(lessonId: string, noteId: string, body: string): Promise<notes.ModResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return notes.instructorReply(me, id(lessonId), id(noteId), String(body ?? ""));
}

export async function groupAdd(lessonId: string, name: string): Promise<notes.ModResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return notes.addGroup(me, id(lessonId), String(name ?? ""));
}

export async function groupRemove(lessonId: string, groupId: string): Promise<notes.ModResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return notes.removeGroup(me, id(lessonId), id(groupId));
}

export async function groupAssign(
  lessonId: string,
  learnerId: string,
  groupId: string | null,
): Promise<notes.ModResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return notes.assignGroup(me, id(lessonId), id(learnerId), groupId ? id(groupId) : null);
}

export async function notesReportPrompt(
  lessonId: string,
): Promise<{ ok: true; prompt: string; included: number; total: number } | Fail> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return notes.reportPromptText(me, id(lessonId));
}

export async function notesReport(
  lessonId: string,
): Promise<{ ok: true; report: string; included: number; total: number } | Fail> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return notes.generateReport(me, id(lessonId));
}
