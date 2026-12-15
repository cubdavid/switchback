import { revalidatePath } from "next/cache";
import { currentInstructor } from "@/auth";
import { H5P_UPLOAD_KIND, h5pToLessonFile } from "@/lib/lesson/h5p";
import { MAX_LESSON_FILE_BYTES } from "@/lib/lesson/transfer";
import { importLesson } from "@/server/lesson-transfer";
import { hit } from "@/server/rate-limit";

const json = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

function readUpload(text: string): { h5p: unknown; content: unknown } | null {
  try {
    const raw = JSON.parse(text) as { kind?: unknown; h5p?: unknown; content?: unknown } | null;
    return raw?.kind === H5P_UPLOAD_KIND ? { h5p: raw.h5p, content: raw.content } : null;
  } catch {
    return null;
  }
}

/**
 * Makes a new draft lesson from an exported lesson file or an H5P Interactive Video. The body is the file's text. A route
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
  // An H5P file arrives as the two JSON files the browser took out of the archive. It is
  // translated to a lesson file here, then checked like any other import.
  let lessonText = text;
  let skipped: string[] = [];
  const upload = text.includes(H5P_UPLOAD_KIND) ? readUpload(text) : null;
  if (upload) {
    const converted = h5pToLessonFile(upload.h5p, upload.content);
    if (!converted.ok) return json(converted, 400);
    lessonText = JSON.stringify(converted.file);
    skipped = converted.skipped.slice(0, 200);
  }
  const result = await importLesson(instructor, lessonText, host);
  if (!result.ok) return json(result, 400);
  revalidatePath("/dashboard", "layout");
  return json({ ...result, skipped });
}
