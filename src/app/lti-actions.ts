"use server";

import { LMS_SESSION_MAX_AGE, verifyLearnerToken } from "@/lib/learner-session";
import { db } from "@/lib/db";
import { signInLearner } from "@/server/play";

/**
 * A learner who arrived from the LMS holds a signed token. When the page did not see their
 * cookie, this sets the cookie again from the token. The token already proves who they are.
 */
export async function claimLearner(token: string): Promise<{ ok: boolean }> {
  const id = await verifyLearnerToken(String(token ?? "").slice(0, 2000));
  const learner = id
    ? await db.learner.findUnique({ where: { id }, select: { id: true, ltiUserId: true } })
    : null;
  if (!learner) return { ok: false };
  // Only LMS launches hand out these tokens, and an LMS session stays short.
  await signInLearner(learner.id, LMS_SESSION_MAX_AGE);
  return { ok: true };
}
