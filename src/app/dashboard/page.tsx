import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { currentInstructor } from "@/auth";
import { SiteHeader } from "@/components/site-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { signOutAction } from "../signin/actions";

export const metadata: Metadata = { title: "Dashboard" };

type LessonRow = {
  id: string;
  title: string;
  status: "DRAFT" | "PUBLISHED";
  shareSlug: string;
  _count: { interactions: number };
};

function LessonList({ lessons }: { lessons: LessonRow[] }) {
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {lessons.map((lesson) => (
        <li key={lesson.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate font-medium">{lesson.title}</p>
            <p className="text-sm text-muted-foreground">
              {lesson._count.interactions} {lesson._count.interactions === 1 ? "interaction" : "interactions"}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Badge variant={lesson.status === "PUBLISHED" ? "default" : "secondary"}>
              {lesson.status === "PUBLISHED" ? "Published" : "Draft"}
            </Badge>
            <Link
              href={`/l/${lesson.shareSlug}`}
              className="text-sm font-medium text-primary underline underline-offset-4"
              aria-label={`Preview ${lesson.title}`}
            >
              Preview
            </Link>
          </div>
        </li>
      ))}
    </ul>
  );
}

async function Dashboard() {
  const instructor = await currentInstructor();
  if (!instructor) redirect("/signin");

  const select = {
    id: true,
    title: true,
    status: true,
    shareSlug: true,
    _count: { select: { interactions: true } },
  } as const;
  const [folders, loose] = await Promise.all([
    db.folder.findMany({
      where: { ownerId: instructor.id },
      orderBy: [{ position: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        lessons: { where: { archivedAt: null }, orderBy: { title: "asc" }, select },
      },
    }),
    db.lesson.findMany({
      where: { ownerId: instructor.id, folderId: null, archivedAt: null },
      orderBy: { title: "asc" },
      select,
    }),
  ]);
  const empty = loose.length === 0 && folders.every((f) => f.lessons.length === 0);

  return (
    <>
      <main id="main" className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-8 px-4 py-10">
        <p className="text-sm text-muted-foreground">Signed in as {instructor.email}</p>
        <h1 className="text-3xl font-semibold tracking-tight">Your lessons</h1>
        {empty && (
          <p className="text-muted-foreground">
            No lessons yet. Run <code>npm run db:seed</code> to add the demo lesson. The lesson editor arrives
            in Stage 2.
          </p>
        )}
        {folders.map((folder) => (
          <section key={folder.id} aria-labelledby={`folder-${folder.id}`} className="flex flex-col gap-3">
            <h2 id={`folder-${folder.id}`} className="text-lg font-medium">
              {folder.name}
            </h2>
            {folder.lessons.length > 0 ? (
              <LessonList lessons={folder.lessons} />
            ) : (
              <p className="text-sm text-muted-foreground">This folder is empty.</p>
            )}
          </section>
        ))}
        {loose.length > 0 && (
          <section aria-labelledby="folder-none" className="flex flex-col gap-3">
            <h2 id="folder-none" className="text-lg font-medium">
              Not in a folder
            </h2>
            <LessonList lessons={loose} />
          </section>
        )}
      </main>
    </>
  );
}

export default function DashboardPage() {
  return (
    <>
      <SiteHeader>
        <form action={signOutAction}>
          <Button type="submit" variant="outline" size="sm">
            Sign out
          </Button>
        </form>
      </SiteHeader>
      <Suspense
        fallback={
          <main id="main" className="p-8 text-muted-foreground">
            <p role="status">Loading your lessons…</p>
          </main>
        }
      >
        <Dashboard />
      </Suspense>
    </>
  );
}
