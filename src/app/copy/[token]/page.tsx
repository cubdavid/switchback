import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { currentInstructor } from "@/auth";
import { AcceptCopy } from "@/components/dashboard/accept-copy";
import { SiteHeader } from "@/components/site-header";
import { lessonByCopyToken } from "@/server/editor";

export const metadata: Metadata = { title: "Copy a lesson", robots: { index: false } };

async function Copy({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const instructor = await currentInstructor();
  const lesson = instructor ? await lessonByCopyToken(token) : null;

  return (
    <main id="main" className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 px-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Copy a lesson</h1>
      {!instructor ? (
        <>
          <p>Sign in as an instructor, then open this link again.</p>
          <Link href="/signin" className="underline underline-offset-4">
            Sign in
          </Link>
        </>
      ) : !lesson ? (
        <p>This copy link is not valid or was turned off. Ask the owner for a new one.</p>
      ) : (
        <>
          <div className="rounded-lg border bg-card p-4">
            <h2 className="text-lg font-medium">{lesson.title}</h2>
            {lesson.description && <p className="text-muted-foreground">{lesson.description}</p>}
            <p className="mt-2 text-sm text-muted-foreground">
              {lesson.ownerName ? `Shared by ${lesson.ownerName}. ` : ""}
              {lesson.clipCount} {lesson.clipCount === 1 ? "video" : "videos"}, {lesson.interactionCount}{" "}
              {lesson.interactionCount === 1 ? "interaction" : "interactions"}.
            </p>
          </div>
          <p className="text-sm text-muted-foreground">
            Your copy starts as a draft. No learner answers or scores come with it.
          </p>
          <AcceptCopy token={token} />
        </>
      )}
    </main>
  );
}

export default function CopyPage({ params }: PageProps<"/copy/[token]">) {
  return (
    <>
      <SiteHeader />
      <Suspense
        fallback={
          <main id="main" className="p-8 text-muted-foreground">
            <p role="status">Loading…</p>
          </main>
        }
      >
        <Copy params={params} />
      </Suspense>
    </>
  );
}
