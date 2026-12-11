"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { currentInstructor } from "@/auth";
import type { StoredDraft } from "@/lib/ai/drafts";
import type { LessonResult } from "@/lib/editor/types";
import * as ai from "@/server/ai-drafts";

// Server actions for AI question drafts. Each one checks the instructor session first.
// Ownership is checked again inside src/server/ai-drafts.ts.

const SIGNED_OUT = { ok: false as const, error: "You are signed out. Sign in again to continue." };
const id = (value: unknown) => String(value ?? "").slice(0, 100);
type Fail = { ok: false; error: string };

export async function aiPrompt(
  lessonId: string,
  options: unknown,
): Promise<{ ok: true; prompt: string } | Fail> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return ai.getPrompt(me, id(lessonId), options);
}

export async function aiImport(lessonId: string, options: unknown, answer: string): Promise<ai.DraftsResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return ai.importDrafts(me, id(lessonId), options, String(answer ?? ""));
}

export async function aiGenerate(lessonId: string, options: unknown): Promise<ai.DraftsResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return ai.generateDrafts(me, id(lessonId), options);
}

export async function aiAccept(
  lessonId: string,
  draftId: string,
): Promise<(LessonResult & { savedId?: string; drafts?: StoredDraft[] }) | Fail> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const result = await ai.acceptDraft(me, id(lessonId), id(draftId), host ? host.split(":")[0] : null);
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function aiDiscard(
  lessonId: string,
  draftId: string | null,
): Promise<{ ok: true; drafts: StoredDraft[] } | Fail> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return ai.discardDrafts(me, id(lessonId), draftId ? id(draftId) : null);
}
