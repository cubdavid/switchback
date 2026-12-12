import { revalidatePath } from "next/cache";
import { currentInstructor } from "@/auth";
import { MAX_LESSON_FILE_BYTES } from "@/lib/lesson/transfer";
import { importLesson } from "@/server/lesson-transfer";
import { hit } from "@/server/rate-limit";

const json = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Makes a new draft lesson from an exported lesson file. The body is the file's text. A route
 * (not a server action) because a file with captions is larger than the action body limit.
 */
export async function POST(request: Request) {
  const instructor = await currentInstructor();
  if (!instructor) return json({ ok: false, error: "You are signed out. Sign in again to continue." }, 401);
  // The session cookie is SameSite=Lax, so another site cannot post here. This check is a second lock.
  // The host as the browser sees it (Vercel forwards it), without the port.
  const host =
    (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))?.split(":")[0] ?? null;
  const origin = request.headers.get("origin");
  if (!origin || !URL.canParse(origin) || new URL(origin).hostname !== host) {
    return json({ ok: false, error: "This request did not come from Switchback." }, 403);
  }
  const limited = await hit("importLesson", instructor.id);
  if (!limited.ok) return json({ ok: false, error: limited.error }, 429);
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_LESSON_FILE_BYTES) {
    return json(
      { ok: false, error: "This file is larger than 4 MB. Remove a caption track and export again." },
      413,
    );
  }
  const text = await request.text();
  // The header can be missing or wrong. Count the bytes that arrived.
  if (Buffer.byteLength(text) > MAX_LESSON_FILE_BYTES) {
    return json(
      { ok: false, error: "This file is larger than 4 MB. Remove a caption track and export again." },
      413,
    );
  }
  const result = await importLesson(instructor, text, host);
  if (!result.ok) return json(result, 400);
  revalidatePath("/dashboard", "layout");
  return json(result);
}
