import "server-only";
import { db } from "@/lib/db";
import { fileSlug, scormPackage } from "@/lib/scorm/package";
import type { Instructor } from "./editor";

// Builds the SCORM package download for the instructor's own published lesson or Trail.

export type ScormDownload =
  { ok: true; fileName: string; bytes: Uint8Array } | { ok: false; status: 404 | 409; error: string };

export async function scormDownload(
  instructor: Instructor,
  kind: "lesson" | "trail",
  id: string,
  origin: string,
): Promise<ScormDownload> {
  const row =
    kind === "lesson"
      ? await db.lesson.findFirst({
          where: { id, ownerId: instructor.id, archivedAt: null, kind: "VIDEO" },
          select: { id: true, title: true, status: true, shareSlug: true },
        })
      : await db.trail.findFirst({
          where: { id, ownerId: instructor.id },
          select: { id: true, title: true, status: true, shareSlug: true },
        });
  if (!row) return { ok: false, status: 404, error: "Not found." };
  if (row.status !== "PUBLISHED") {
    return { ok: false, status: 409, error: "Publish first. Learners see only published work." };
  }
  const url = `${origin}/${kind === "lesson" ? "l" : "t"}/${row.shareSlug}`;
  return {
    ok: true,
    fileName: `${fileSlug(row.title, kind)}-scorm.zip`,
    bytes: scormPackage(row.id, row.title, url),
  };
}

export function scormResponse(download: ScormDownload): Response {
  if (!download.ok) return new Response(download.error, { status: download.status });
  return new Response(download.bytes as BodyInit, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${download.fileName}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** The address of this site as the visitor sees it. */
export function requestOrigin(headers: Headers): string {
  const host = headers.get("x-forwarded-host") ?? headers.get("host") ?? "localhost:3000";
  const proto = headers.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
