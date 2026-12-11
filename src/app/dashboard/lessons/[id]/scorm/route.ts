import type { NextRequest } from "next/server";
import { currentInstructor } from "@/auth";
import { requestOrigin, scormDownload, scormResponse } from "@/server/scorm-export";

/** Downloads the SCORM 1.2 package for this lesson. */
export async function GET(request: NextRequest, ctx: RouteContext<"/dashboard/lessons/[id]/scorm">) {
  const instructor = await currentInstructor();
  if (!instructor) return new Response("Sign in first.", { status: 401 });
  const { id } = await ctx.params;
  return scormResponse(await scormDownload(instructor, "lesson", id, requestOrigin(request.headers)));
}
