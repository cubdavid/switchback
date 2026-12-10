import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { currentInstructor } from "@/auth";
import { SiteHeader } from "@/components/site-header";
import { Badge } from "@/components/ui/badge";
import { db } from "@/lib/db";
import { INTERACTION_LABELS } from "@/lib/interactions/schema";
import { formatTimestamp } from "@/lib/time";

/** Tab title is the lesson title. Drafts and unknown slugs get a generic title, so draft names stay private. */
export async function generateMetadata({ params }: PageProps<"/l/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const lesson = await db.lesson.findUnique({
    where: { shareSlug: slug },
    select: { title: true, status: true, archivedAt: true },
  });
  return { title: lesson && lesson.status === "PUBLISHED" && !lesson.archivedAt ? lesson.title : "Lesson" };
}

function embedUrl(provider: "YOUTUBE" | "VIMEO", videoRef: string, startSec: number) {
  const start = Math.floor(startSec);
  return provider === "YOUTUBE"
    ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoRef)}?start=${start}`
    : `https://player.vimeo.com/video/${encodeURIComponent(videoRef)}#t=${start}s`;
}

async function Lesson({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const lesson = await db.lesson.findUnique({
    where: { shareSlug: slug },
    select: {
      title: true,
      description: true,
      status: true,
      archivedAt: true,
      ownerId: true,
      clips: {
        orderBy: { position: "asc" },
        select: { id: true, provider: true, videoRef: true, title: true, startSec: true },
      },
      // Stage 0 preview lists type and time only. Answers and configs stay on the server.
      interactions: {
        where: { archivedAt: null },
        orderBy: [{ clip: { position: "asc" } }, { timeSec: "asc" }, { position: "asc" }],
        select: { id: true, type: true, timeSec: true, points: true },
      },
    },
  });
  if (!lesson || lesson.archivedAt) notFound();
  if (lesson.status !== "PUBLISHED") {
    // Drafts are visible to their owner only.
    const instructor = await currentInstructor();
    if (instructor?.id !== lesson.ownerId) notFound();
  }
  const clip = lesson.clips[0];

  return (
    <main
      id="main"
      className="mx-auto grid w-full max-w-6xl flex-1 gap-6 px-4 py-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
    >
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">{lesson.title}</h1>
        {lesson.description && <p className="text-muted-foreground">{lesson.description}</p>}
        {clip ? (
          <div className="aspect-video overflow-hidden rounded-lg border bg-black">
            <iframe
              src={embedUrl(clip.provider, clip.videoRef, clip.startSec)}
              title={clip.title ?? lesson.title}
              className="h-full w-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
            />
          </div>
        ) : (
          <p className="text-muted-foreground">This lesson has no video yet.</p>
        )}
      </div>
      <aside aria-labelledby="interactions-heading" className="flex flex-col gap-3">
        <h2 id="interactions-heading" className="text-lg font-medium">
          Interactions in this lesson
        </h2>
        <p className="text-sm text-muted-foreground">
          Stage 0 preview. The interactive player arrives in Stage 1 and shows each interaction here while the
          video is paused.
        </p>
        <ol className="divide-y rounded-lg border bg-card">
          {lesson.interactions.map((interaction) => (
            <li key={interaction.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span className="flex items-center gap-3">
                <span className="font-mono text-muted-foreground tabular-nums">
                  <span className="sr-only">At </span>
                  {formatTimestamp(interaction.timeSec)}
                </span>
                {INTERACTION_LABELS[interaction.type]}
              </span>
              {interaction.points > 0 && (
                <Badge variant="secondary">
                  {interaction.points} <span aria-hidden="true">pt</span>
                  <span className="sr-only">{interaction.points === 1 ? "point" : "points"}</span>
                </Badge>
              )}
            </li>
          ))}
        </ol>
      </aside>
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
