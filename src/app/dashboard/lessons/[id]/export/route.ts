import { currentInstructor } from "@/auth";
import { lessonFileName } from "@/lib/lesson/transfer";
import { exportLesson } from "@/server/lesson-transfer";

/** Downloads one lesson's content as a file. No learner data is in it. */
export async function GET(_request: Request, { params }: RouteContext<"/dashboard/lessons/[id]/export">) {
  const instructor = await currentInstructor();
  if (!instructor) return new Response("Sign in first.", { status: 401 });
  const { id } = await params;
  const result = await exportLesson(instructor, String(id).slice(0, 100));
  if (!result.ok) return new Response(result.error, { status: 404 });
  return new Response(JSON.stringify(result.file, null, 1), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${lessonFileName(result.file.lesson.title)}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
