import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import "katex/dist/katex.min.css";
import { currentInstructor } from "@/auth";
import { GradebookView } from "@/components/gradebook/gradebook-view";
import { InstructorHeader } from "@/components/site-header";
import { CanvasSends } from "@/components/canvas/send-to-canvas";
import { LtiSync } from "@/components/lti/lti-sync";
import { getCanvasStatus, listSends } from "@/server/canvas";
import { ltiGrades } from "@/server/lti";
import { getGradebook } from "@/server/gradebook";

export const metadata: Metadata = { title: "Grades" };
// Send to Canvas and Send grades make several Canvas calls in one request.
export const maxDuration = 60;

async function Grades({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const instructor = await currentInstructor();
  if (!instructor) redirect("/signin");
  const gradebook = await getGradebook(instructor, id);
  if (!gradebook) notFound();
  const [status, sends, lti] = await Promise.all([
    getCanvasStatus(instructor),
    gradebook.trail ? [] : listSends(instructor, "lesson", id),
    ltiGrades(instructor, { kind: "lesson", id }),
  ]);
  return (
    <main id="main" className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-6">
      <GradebookView initial={gradebook} />
      {lti && <LtiSync target={`lesson:${id}`} info={lti} />}
      <CanvasSends sends={sends} connected={status !== null} gradedOnly level="h2" />
    </main>
  );
}

export default function GradesPage({ params }: PageProps<"/dashboard/lessons/[id]/grades">) {
  return (
    <>
      <InstructorHeader />
      <Suspense
        fallback={
          <main id="main" className="p-8 text-muted-foreground">
            <p role="status">Loading grades…</p>
          </main>
        }
      >
        <Grades params={params} />
      </Suspense>
    </>
  );
}
