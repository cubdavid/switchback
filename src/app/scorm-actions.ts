"use server";

import { z } from "zod";
import type { ScormScore } from "@/lib/scorm/messages";
import * as play from "@/server/play";
import { scormScore } from "@/server/scorm";
import * as trails from "@/server/trail-play";

// Server actions for a lesson or Trail that runs inside a SCORM package. The package's launcher
// passes on the student's name from the LMS, so the learner starts with no form.

const nameSchema = z
  .string()
  .transform((n) => n.replaceAll("\u0000", "").trim())
  .pipe(z.string().min(1).max(120));
const kindOf = (value: unknown) => (value === "trail" ? "trail" : "lesson");

/**
 * Signs the browser in as a new learner with the name the LMS gave. There is no email. The name
 * is as trustworthy as a typed one: the learner's own browser passes it on.
 */
export async function joinScorm(
  kind: "lesson" | "trail",
  slug: string,
  name: string,
): Promise<{ ok: true; token: string } | { ok: false }> {
  const parsed = nameSchema.safeParse(name);
  if (!parsed.success) return { ok: false };
  if (kindOf(kind) === "trail") {
    const trail = await trails.getPlayableTrail(String(slug));
    if (!trail) return { ok: false };
    const { learner, token } = await play.createLearner(parsed.data, null);
    await trails.ensureTrailAttempt(trail, learner);
    return { ok: true, token };
  }
  const lesson = await play.getPlayableLesson(String(slug));
  if (!lesson || lesson.kind !== "VIDEO") return { ok: false };
  const { token } = await play.createLearner(parsed.data, null);
  return { ok: true, token };
}

/** The learner's own score of record, for the launcher to pass to the LMS. */
export async function scormReport(
  kind: "lesson" | "trail",
  slug: string,
  token?: string | null,
): Promise<ScormScore | null> {
  const learner = await play.resolveLearner(token);
  if (!learner || learner.isPreview) return null;
  return scormScore(kindOf(kind), String(slug), learner);
}
