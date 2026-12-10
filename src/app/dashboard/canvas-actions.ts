"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { currentInstructor } from "@/auth";
import * as canvas from "@/server/canvas";

// Server actions for the Canvas connection, "Send to Canvas" and the grade push. Each one checks
// the instructor session first. Ownership is checked again inside src/server/canvas.ts.

const SIGNED_OUT = { ok: false as const, error: "You are signed out. Sign in again to continue." };
const text = (value: unknown, max = 500) => String(value ?? "").slice(0, max);
const id = (value: unknown) => text(value, 100);

/** The address of this site, for the links placed in Canvas. */
async function siteOrigin(): Promise<string> {
  const list = await headers();
  const host = list.get("x-forwarded-host") ?? list.get("host") ?? "localhost:3000";
  const proto = list.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function connectCanvas(baseUrl: string, token: string) {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await canvas.connectCanvas(me, text(baseUrl, 300), text(token, 600));
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function disconnectCanvas() {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await canvas.disconnectCanvas(me);
  revalidatePath("/dashboard", "layout");
  return result;
}

export async function canvasCourses() {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return canvas.listCourses(me);
}

export async function canvasModules(courseId: string) {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  return canvas.listModules(me, id(courseId));
}

export async function sendToCanvas(input: {
  kind: "lesson" | "trail";
  targetId: string;
  courseId: string;
  moduleId: string;
  graded: boolean;
  publish: boolean;
}) {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await canvas.sendToCanvas(
    me,
    {
      kind: input?.kind === "trail" ? "trail" : "lesson",
      targetId: id(input?.targetId),
      courseId: id(input?.courseId),
      moduleId: id(input?.moduleId),
      graded: input?.graded === true,
      publish: input?.publish === true,
    },
    await siteOrigin(),
  );
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function forgetCanvasSend(sendId: string) {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await canvas.forgetSend(me, id(sendId));
  revalidatePath("/dashboard", "layout");
  return result;
}

export async function sendCanvasGrades(sendId: string) {
  const me = await currentInstructor();
  if (!me) return SIGNED_OUT;
  const result = await canvas.sendGrades(me, id(sendId), await siteOrigin());
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}
