import type { NextRequest } from "next/server";
import { currentInstructor } from "@/auth";
import { requestOrigin, scormDownload, scormResponse } from "@/server/scorm-export";

/** Downloads the SCORM 1.2 package for this trail. */
export async function GET(request: NextRequest, ctx: RouteContext<"/dashboard/trails/[id]/scorm">) {
  const instructor = await currentInstructor();
  if (!instructor) return new Response("Sign in first.", { status: 401 });
  const { id } = await ctx.params;
  return scormResponse(await scormDownload(instructor, "trail", id, requestOrigin(request.headers)));
}
