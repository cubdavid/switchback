"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentInstructor } from "@/auth";
import type { TrailResult } from "@/lib/trail/types";
import { signInLearner } from "@/server/play";
import * as trails from "@/server/trails";

// Server actions for Trails on the dashboard and in the Trail editor. Each one checks the
// instructor session first. Ownership is checked again inside src/server/trails.ts.

type Simple = { ok: true } | { ok: false; error: string };
const SIGNED_OUT = { ok: false as const, error: "You are signed out. Sign in again to continue." };
const text = (value: unknown, max = 500) => String(value ?? "").slice(0, max);
const id = (value: unknown) => text(value, 100);

export async function createTrail(title: string): Promise<{ ok: false; error: string }> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await trails.createTrail(me, text(title));
  if (!result.ok) return result;
  revalidatePath("/dashboard", "layout");
  redirect(`/dashboard/trails/${result.id}`);
}

export async function removeTrail(trailId: string): Promise<Simple> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await trails.removeTrail(me, id(trailId));
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

/** Signs this browser in as the instructor's preview learner and opens the Trail. */
export async function previewTrail(trailId: string): Promise<{ ok: false; error: string }> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await trails.prepareTrailPreview(me, id(trailId));
  if (!result.ok) return result;
  await signInLearner(result.learnerId);
  redirect(`/t/${result.shareSlug}`);
}

export async function saveTrail(trailId: string, input: unknown): Promise<TrailResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await trails.saveTrail(me, id(trailId), input);
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function setTrailStatus(trailId: string, status: "DRAFT" | "PUBLISHED"): Promise<TrailResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await trails.setTrailStatus(me, id(trailId), status === "PUBLISHED" ? "PUBLISHED" : "DRAFT");
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function addLeg(
  trailId: string,
  input: { type: string; title: string; lessonId: string | null },
): Promise<TrailResult & { legId?: string }> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await trails.addLeg(me, id(trailId), {
    type: text(input?.type, 40),
    title: text(input?.title),
    lessonId: input?.lessonId ? id(input.lessonId) : null,
  });
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function saveLeg(
  trailId: string,
  legId: string,
  input: { title: string; counts: boolean; html: string; lessonId: string | null },
): Promise<TrailResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return trails.saveLeg(me, id(trailId), id(legId), {
    title: text(input?.title),
    counts: input?.counts === true,
    html: text(input?.html, 60_000),
    lessonId: input?.lessonId ? id(input.lessonId) : null,
  });
}

export async function moveLeg(trailId: string, legId: string, direction: -1 | 1): Promise<TrailResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return trails.moveLeg(me, id(trailId), id(legId), direction === -1 ? -1 : 1);
}

export async function removeLeg(trailId: string, legId: string): Promise<TrailResult> {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await trails.removeLeg(me, id(trailId), id(legId));
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}
