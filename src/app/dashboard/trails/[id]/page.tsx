import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import "katex/dist/katex.min.css";
import { currentInstructor } from "@/auth";
import { InstructorHeader } from "@/components/site-header";
import { TrailEditor } from "@/components/trail/trail-editor";
import { getCanvasStatus, listSends } from "@/server/canvas";
import { getEditorTrail, getTrailGrades } from "@/server/trails";

export const metadata: Metadata = { title: "Edit Trail" };
// Send to Canvas and Send grades make several Canvas calls in one request.
export const maxDuration = 60;

async function Editor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const instructor = await currentInstructor();
  if (!instructor) redirect("/signin");
  const trail = await getEditorTrail(instructor, id);
  if (!trail) notFound();
  const [status, sends, grades] = await Promise.all([
    getCanvasStatus(instructor),
    listSends(instructor, "trail", id),
    getTrailGrades(instructor, id),
  ]);
  const canvas = { connected: status !== null, sends, points: grades?.maxScore ?? 0 };
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");

  return (
    <main id="main" className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-4 py-6">
      <TrailEditor initial={trail} origin={`${proto}://${host}`} canvas={canvas} />
    </main>
  );
}

export default function EditTrailPage({ params }: PageProps<"/dashboard/trails/[id]">) {
  return (
    <>
      <InstructorHeader />
      <Suspense
        fallback={
          <main id="main" className="p-8 text-muted-foreground">
            <p role="status">Loading the Trail editor…</p>
          </main>
        }
      >
        <Editor params={params} />
      </Suspense>
    </>
  );
}
