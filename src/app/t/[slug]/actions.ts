"use server";

import { after } from "next/server";
import { z } from "zod";
import { syncTrailWork } from "@/server/lti";
import * as play from "@/server/play";
import { hitByAddress } from "@/server/rate-limit";
import * as trails from "@/server/trail-play";

// Server actions for the Trail a learner walks through. Each one re-checks the Trail and the
// learner. Answers inside a section go through the lesson actions in src/app/l/[slug]/actions.ts.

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

type Simple = { ok: true } | { ok: false; error: string };

export async function joinTrail(
  slug: string,
  input: { name: string; email: string },
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const trail = await trails.getPlayableTrail(String(slug));
  if (!trail) return { ok: false, error: "This Trail is not available." };
  const parsed = joinSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check your name and email." };
  const limited = await hitByAddress("join");
  if (!limited.ok) return { ok: false, error: limited.error };
  const { learner, token } = await play.createLearner(parsed.data.name, parsed.data.email);
  await trails.ensureTrailAttempt(trail, learner);
  return { ok: true, token };
}

/** A learner who already signed in on this browser starts the Trail. */
export async function startTrail(slug: string): Promise<Simple> {
  const trail = await trails.getPlayableTrail(String(slug));
  const learner = trail ? await play.resolveLearner() : null;
  if (!trail || !learner) return { ok: false, error: "Your session ended. Reload the page to continue." };
  await trails.ensureTrailAttempt(trail, learner);
  return { ok: true };
}

export async function markPageRead(slug: string, legId: string): Promise<Simple> {
  const trail = await trails.getPlayableTrail(String(slug));
  const learner = trail ? await play.resolveLearner() : null;
  if (!trail || !learner) return { ok: false, error: "Your session ended. Reload the page to continue." };
  const result = await trails.markTextDone(trail, learner, String(legId).slice(0, 100));
  // The last page read may finish the Trail: a learner who came from the LMS gets the score there.
  if (result.ok && !learner.isPreview) {
    after(() => syncTrailWork(trail.id, learner.id).catch(() => undefined));
  }
  return result;
}
