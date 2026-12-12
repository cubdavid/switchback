"use server";

import { revalidatePath } from "next/cache";
import { currentInstructor } from "@/auth";
import { parseTarget } from "@/lib/lti/lti";
import * as lti from "@/server/lti";

// Server actions for the LTI connection page and the "Send scores to the LMS" button. Each one
// checks the instructor session first. Ownership is checked again inside src/server/lti.ts.

const SIGNED_OUT = { ok: false as const, error: "You are signed out. Sign in again to continue." };

export async function addLtiPlatform(input: Record<string, string>) {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(input ?? {}).slice(0, 12)) {
    clean[String(key).slice(0, 40)] = String(value ?? "").slice(0, 600);
  }
  const result = await lti.addPlatform(me, clean);
  if (result.ok) revalidatePath("/dashboard/lti");
  return result;
}

export async function removeLtiPlatform(id: string) {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await lti.removePlatform(me, String(id ?? "").slice(0, 100));
  if (result.ok) revalidatePath("/dashboard/lti");
  return result;
}

export async function setLtiPlatformActive(id: string, active: boolean) {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await lti.setPlatformActive(me, String(id ?? "").slice(0, 100), active === true);
  if (result.ok) revalidatePath("/dashboard/lti");
  return result;
}

export async function saveLmsEmail(email: string) {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await lti.setLmsEmail(me, String(email ?? "").slice(0, 300));
  if (result.ok) revalidatePath("/dashboard/lti");
  return result;
}

export async function sendLtiScores(target: string) {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const parsed = parseTarget(String(target ?? "").slice(0, 120));
  if (!parsed) return { ok: false as const, error: "This lesson or Trail no longer exists." };
  const result = await lti.syncTarget(me, parsed);
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}
