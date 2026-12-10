import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import "katex/dist/katex.min.css";
import { currentInstructor } from "@/auth";
import { LessonEditor } from "@/components/editor/lesson-editor";
import { QuestionSetEditor } from "@/components/editor/question-set-editor";
import { SiteHeader } from "@/components/site-header";
import { getCanvasStatus, listSends } from "@/server/canvas";
import { getEditorLesson } from "@/server/editor";
import { getGradebook } from "@/server/gradebook";

export const metadata: Metadata = { title: "Edit lesson" };
// Send to Canvas and Send grades make several Canvas calls in one request.
export const maxDuration = 60;

async function Editor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const instructor = await currentInstructor();
  if (!instructor) redirect("/signin");
  const lesson = await getEditorLesson(instructor, id);
  if (!lesson) notFound();
  const video = lesson.kind === "VIDEO";
  const [status, sends, book] = await Promise.all([
    getCanvasStatus(instructor),
    video ? listSends(instructor, "lesson", id) : [],
    video ? getGradebook(instructor, id) : null,
  ]);
  const canvas = { connected: status !== null, sends, points: book?.maxScore ?? 0 };
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  // The stand-in player is for automated tests only and never runs on Vercel.
  const fakePlayer = process.env.E2E_TEST_HOOKS === "1" && !process.env.VERCEL;

  return (
    <main id="main" className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-4 py-6">
      {lesson.kind === "QUESTIONS" ? (
        <QuestionSetEditor initial={lesson} />
      ) : (
        <LessonEditor
          initial={lesson}
          fakePlayer={fakePlayer}
          origin={`${proto}://${host}`}
          canvas={canvas}
        />
      )}
    </main>
  );
}

export default function EditLessonPage({ params }: PageProps<"/dashboard/lessons/[id]">) {
  return (
    <>
      <SiteHeader />
      <Suspense
        fallback={
          <main id="main" className="p-8 text-muted-foreground">
            <p role="status">Loading the editor…</p>
          </main>
        }
      >
        <Editor params={params} />
      </Suspense>
    </>
  );
}
