"use server";

import { createHash } from "node:crypto";
import { z } from "zod";
import type { ScormScore } from "@/lib/scorm/messages";
import { verifyLearnerToken } from "@/lib/learner-session";
import * as play from "@/server/play";
import { hitByAddress } from "@/server/rate-limit";
import { scormScore } from "@/server/scorm";
import * as trails from "@/server/trail-play";

// Server actions for a lesson or Trail that runs inside a SCORM package. The package's launcher
// passes on the student's name and LMS ID, so the learner starts with no form.

const nameSchema = z
  .string()
  .transform((n) => n.replaceAll("\u0000", "").trim())
  .pipe(z.string().min(1).max(120));
const kindOf = (value: unknown) => (value === "trail" ? "trail" : "lesson");
/** Only a hash of the LMS student ID is kept, in the browser. */
const whoOf = (lmsId: string) =>
  createHash("sha256").update(`switchback-scorm:${lmsId}`).digest("hex").slice(0, 32);

export type ScormEnter =
  /** This browser's learner belongs to this LMS student. */
  | { status: "ok"; who: string }
  /** A new learner was made. The page must reload to show them. */
  | { status: "created"; who: string; token: string }
  /** No learner, and none was made. The usual form shows. */
  | { status: "none" };

/**
 * Makes sure the learner in this browser belongs to the LMS student who opened the package.
 * A shared computer keeps the last student's sign-in, so a sign-in that belongs to a different
 * LMS student is never reused: that student gets their own new learner. An LMS ID or name is
 * never used to find an existing learner, so nobody gets into someone else's work by claiming
 * their ID.
 */
export async function scormEnter(
  kind: "lesson" | "trail",
  slug: string,
  student: { id: string; name: string },
  kept: { token: string | null; who: string | null },
  mayCreate: boolean,
): Promise<ScormEnter> {
  const lmsId = String(student?.id ?? "").slice(0, 300);
  if (!lmsId) return { status: "none" };
  const who = whoOf(lmsId);

  // The cookie's learner counts when the cookie pair names this student. Without cookies, the
  // token the tab kept counts when the tab kept it for this student.
  const cookieLearner = (await play.readScormWho()) === who ? await play.resolveLearner() : null;
  const tokenOk = kept?.who === who && (await verifyLearnerToken(kept?.token)) !== null;
  if (cookieLearner || tokenOk) return { status: "ok", who };

  const parsed = nameSchema.safeParse(student?.name);
  if (!mayCreate || !parsed.success) return { status: "none" };
  if (!(await hitByAddress("join")).ok) return { status: "none" };
  let token: string;
  if (kindOf(kind) === "trail") {
    const trail = await trails.getPlayableTrail(String(slug));
    if (!trail) return { status: "none" };
    const made = await play.createLearner(parsed.data, null);
    await trails.ensureTrailAttempt(trail, made.learner);
    token = made.token;
  } else {
    const lesson = await play.getPlayableLesson(String(slug));
    if (!lesson || lesson.kind !== "VIDEO") return { status: "none" };
    token = (await play.createLearner(parsed.data, null)).token;
  }
  await play.setScormWho(who);
  return { status: "created", who, token };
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
