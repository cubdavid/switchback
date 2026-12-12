import { currentInstructor } from "@/auth";
import { backupFileName, buildBackup } from "@/server/backup";
import { hit } from "@/server/rate-limit";

/** Downloads a full copy of the signed-in instructor's data as one JSON file. */
export async function GET() {
  const instructor = await currentInstructor();
  if (!instructor) return new Response("Sign in first.", { status: 401 });
  const limited = await hit("backup", instructor.id);
  if (!limited.ok) {
    return new Response(limited.error, {
      status: 429,
      headers: { "Retry-After": String(limited.retryAfterSec) },
    });
  }
  const body = JSON.stringify(await buildBackup(instructor), null, 1);
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${backupFileName()}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
