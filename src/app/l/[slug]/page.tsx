import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import "katex/dist/katex.min.css";
import { LessonPlayer } from "@/components/player/lesson-player";
import { LtiHandoff } from "@/components/player/lti-handoff";
import { ScormBridge } from "@/components/player/scorm-bridge";
import { SiteHeader } from "@/components/site-header";
import { db } from "@/lib/db";
import { getPlayableLesson, getVisitor, toLessonView } from "@/server/play";

// Sending a score to the LMS after an answer runs past the reply.
export const maxDuration = 60;

/** Tab title is the lesson title. Drafts and unknown slugs get a generic title, so draft names stay private. */
export async function generateMetadata({ params }: PageProps<"/l/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const lesson = await db.lesson.findUnique({
    where: { shareSlug: slug },
    select: { title: true, status: true, archivedAt: true },
  });
  return { title: lesson && lesson.status === "PUBLISHED" && !lesson.archivedAt ? lesson.title : "Lesson" };
}

async function Lesson({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const lesson = await getPlayableLesson(slug);
  // The questions of a Trail section open inside their Trail, never on their own.
  if (!lesson || lesson.kind !== "VIDEO") notFound();
  const visitor = await getVisitor(lesson);
  // The stand-in player is for automated tests only and never runs on Vercel.
  const fakePlayer = process.env.E2E_TEST_HOOKS === "1" && !process.env.VERCEL;

  return (
    <main id="main" className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-4 py-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{lesson.title}</h1>
        {lesson.description && <p className="text-muted-foreground">{lesson.description}</p>}
      </div>
      <LtiHandoff />
      <ScormBridge kind="lesson" slug={lesson.shareSlug} />
      <LessonPlayer lesson={toLessonView(lesson)} visitor={visitor} fakePlayer={fakePlayer} />
    </main>
  );
}

export default function LessonPage({ params }: PageProps<"/l/[slug]">) {
  return (
    <>
      <SiteHeader />
      <Suspense
        fallback={
          <main id="main" className="p-8 text-muted-foreground">
            <p role="status">Loading lesson…</p>
          </main>
        }
      >
        <Lesson params={params} />
      </Suspense>
    </>
  );
}
