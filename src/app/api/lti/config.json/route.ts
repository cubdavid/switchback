import type { NextRequest } from "next/server";
import { canvasConfig } from "@/lib/lti/lti";
import { requestOrigin } from "@/server/scorm-export";

/** The settings a Canvas admin loads into a new LTI developer key ("Enter URL"). */
export function GET(request: NextRequest) {
  return Response.json(canvasConfig(requestOrigin(request.headers)), {
    headers: { "Cache-Control": "no-store" },
  });
}
