import type { NextRequest } from "next/server";
import { handlers } from "@/auth";

export const { GET } = handlers;

/**
 * Sign-in emails start only from the sign-in form's server action, which applies the rate limit
 * and gives the same answer for every address. A direct post to the Auth.js email endpoint would
 * skip both, so it is refused here. The action calls Auth.js in process and never comes this way.
 */
export async function POST(request: NextRequest) {
  if (/\/signin\/(nodemailer|email)\/?$/.test(request.nextUrl.pathname)) {
    return new Response("Use the sign-in page.", { status: 404 });
  }
  return handlers.POST(request);
}
