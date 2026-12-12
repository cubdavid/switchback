import type { NextRequest } from "next/server";
import { errorPage, htmlResponse } from "@/lib/lti/pages";
import { startLogin } from "@/server/lti";
import { hitByAddress } from "@/server/rate-limit";
import { requestOrigin } from "@/server/scorm-export";

// Step 1 of an LTI 1.3 launch: the LMS asks Switchback to start a sign-in. Switchback answers by
// sending the browser back to the LMS with a one-time state and nonce.

async function login(request: NextRequest, params: Record<string, string>) {
  const limited = await hitByAddress("ltiLogin", request.headers);
  if (!limited.ok) {
    return htmlResponse(
      errorPage(
        "Too many sign-ins from this network right now. Wait a minute, then open the assignment again.",
      ),
      429,
    );
  }
  const result = await startLogin(params, requestOrigin(request.headers));
  if (!result.ok) return htmlResponse(errorPage(result.error), 400);
  return new Response(null, {
    status: 303,
    headers: { Location: result.redirect, "Cache-Control": "no-store" },
  });
}

export async function GET(request: NextRequest) {
  return login(request, Object.fromEntries(request.nextUrl.searchParams));
}

export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const params: Record<string, string> = {};
  for (const [key, value] of form ?? []) if (typeof value === "string") params[key] = value;
  return login(request, params);
}
