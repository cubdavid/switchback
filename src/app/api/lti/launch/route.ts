import { after, type NextRequest } from "next/server";
import { errorPage, htmlResponse, pickerPage } from "@/lib/lti/pages";
import { handleLaunch, syncAfterLaunch } from "@/server/lti";
import { requestOrigin } from "@/server/scorm-export";

// Step 2 of an LTI 1.3 launch: the LMS posts a signed ID token. After every check passes, a
// student lands in the lesson or Trail and an instructor who is adding content gets the picker.

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const text = (name: string) => {
    const value = form?.get(name);
    return typeof value === "string" ? value : "";
  };
  if (text("error")) {
    return htmlResponse(errorPage("The LMS did not complete the sign-in. Open the activity again."), 400);
  }
  const origin = requestOrigin(request.headers);
  const result = await handleLaunch({ idToken: text("id_token"), state: text("state") }, origin);
  if (result.kind === "error") return htmlResponse(errorPage(result.message), 400);
  if (result.kind === "picker") {
    return htmlResponse(pickerPage({ action: `${origin}/api/lti/deeplink`, ...result }));
  }
  const { sync } = result;
  // A score graded since the last visit goes out now, after the student is on their way.
  if (sync) after(() => syncAfterLaunch(sync.linkId, sync.learnerId).catch(() => undefined));
  return new Response(null, { status: 303, headers: { Location: result.url, "Cache-Control": "no-store" } });
}

/** A person who opens the address directly gets a plain explanation. */
export function GET() {
  return htmlResponse(errorPage("Open this activity from your course in the LMS."), 405);
}
