import type { NextRequest } from "next/server";
import { errorPage, htmlResponse, returnPage } from "@/lib/lti/pages";
import { finishDeepLink } from "@/server/lti";
import { requestOrigin } from "@/server/scorm-export";

/** The picker posts here. The answer is a signed message the browser carries back to the LMS. */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const text = (name: string) => {
    const value = form?.get(name);
    return typeof value === "string" ? value : "";
  };
  const result = await finishDeepLink(text("ticket"), text("choice"), requestOrigin(request.headers));
  if (!result.ok) return htmlResponse(errorPage(result.error), 400);
  return htmlResponse(returnPage(result.returnUrl, result.jwt));
}
