"use server";

import { currentInstructor } from "@/auth";
import * as learners from "@/server/learners";

// Server actions for the "Data and backup" page. Each one checks the instructor session first.
// Which records an instructor may see or delete is decided inside src/server/learners.ts.

const SIGNED_OUT = { ok: false as const, error: "You are signed out. Sign in again to continue." };

export async function searchLearners(query: string) {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return learners.findLearners(me, String(query ?? ""));
}

export async function deleteLearnerRecord(learnerId: string) {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return learners.deleteLearner(me, String(learnerId ?? "").slice(0, 100));
}
