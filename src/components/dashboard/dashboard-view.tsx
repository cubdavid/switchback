"use client";

import { thenFocusMain } from "@/lib/focus";
import Link from "next/link";
import { useState, useTransition } from "react";
import {
  copyLesson,
  createFolder,
  createLesson,
  deleteFolder,
  moveLesson,
  previewLesson,
  removeLesson,
  renameFolder,
} from "@/app/dashboard/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DashboardData, DashboardLesson } from "@/lib/editor/types";

const selectClass =
  "h-8 rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

type Run = (work: () => Promise<{ ok: boolean; error?: string }>, done?: string) => void;

export function DashboardView({ data }: { data: DashboardData }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const run: Run = (work, done) => {
    setError(null);
    startTransition(async () => {
      const result = await work().catch(() => ({ ok: false, error: "Something went wrong. Try again." }));
      // An action that redirects resolves with nothing.
      if (!result) return;
      if (!result.ok) setError(result.error ?? "Something went wrong. Try again.");
      else if (done) setNotice((old) => (old === done ? `${done} ` : done));
    });
  };

  const loose = data.lessons.filter((l) => !l.folderId);
  const empty = data.lessons.length === 0;

  return (
    <div className="flex flex-col gap-8">
      <div role="status" aria-live="polite" className="sr-only">
        {notice}
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      )}

      <section aria-labelledby="new-lesson" className="rounded-lg border bg-card p-4">
        <h2 id="new-lesson" className="text-lg font-medium">
          New lesson
        </h2>
        <form
          className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            run(() =>
              createLesson({
                title: String(form.get("title") ?? ""),
                videoUrl: String(form.get("videoUrl") ?? ""),
                folderId: String(form.get("folderId") ?? "") || null,
              }),
            );
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-title">Lesson title</Label>
            <Input id="new-title" name="title" required maxLength={200} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-video">YouTube or Vimeo address</Label>
            <Input id="new-video" name="videoUrl" required placeholder="https://www.youtube.com/watch?v=…" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-folder">Folder</Label>
            <select id="new-folder" name="folderId" className={selectClass} defaultValue="">
              <option value="">Not in a folder</option>
              {data.folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" disabled={pending}>
            Create lesson
          </Button>
        </form>
      </section>

      {empty && <p className="text-muted-foreground">No lessons yet. Create your first one above.</p>}

      {data.folders.map((folder) => (
        <FolderSection
          key={folder.id}
          folder={folder}
          lessons={data.lessons.filter((l) => l.folderId === folder.id)}
          folders={data.folders}
          pending={pending}
          run={run}
        />
      ))}

      {loose.length > 0 && (
        <section aria-labelledby="folder-none" className="flex flex-col gap-3">
          <h2 id="folder-none" className="text-lg font-medium">
            Not in a folder
          </h2>
          <LessonList lessons={loose} folders={data.folders} pending={pending} run={run} />
        </section>
      )}

      <section aria-labelledby="new-folder-heading" className="flex flex-col gap-2">
        <h2 id="new-folder-heading" className="text-lg font-medium">
          New folder
        </h2>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const name = String(new FormData(form).get("name") ?? "");
            run(async () => {
              const result = await createFolder(name);
              if (result.ok) form.reset();
              return result;
            }, `Folder ${name} created.`);
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="folder-name">Folder name</Label>
            <Input id="folder-name" name="name" required maxLength={80} className="w-64" />
          </div>
          <Button type="submit" variant="outline" disabled={pending}>
            Create folder
          </Button>
        </form>
      </section>
    </div>
  );
}

function FolderSection({
  folder,
  lessons,
  folders,
  pending,
  run,
}: {
  folder: { id: string; name: string };
  lessons: DashboardLesson[];
  folders: { id: string; name: string }[];
  pending: boolean;
  run: Run;
}) {
  const [renaming, setRenaming] = useState(false);
  return (
    <section aria-labelledby={`folder-${folder.id}`} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`folder-${folder.id}`} className="text-lg font-medium">
          {folder.name}
        </h2>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => setRenaming((v) => !v)}>
            Rename<span className="sr-only"> folder {folder.name}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => {
              if (
                window.confirm(
                  `Delete the folder "${folder.name}"? Its lessons stay and move out of the folder.`,
                )
              ) {
                run(
                  thenFocusMain(() => deleteFolder(folder.id)),
                  `Folder ${folder.name} deleted.`,
                );
              }
            }}
          >
            Delete<span className="sr-only"> folder {folder.name}</span>
          </Button>
        </div>
      </div>
      {renaming && (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get("name") ?? "");
            run(async () => {
              const result = await renameFolder(folder.id, name);
              if (result.ok) setRenaming(false);
              return result;
            }, "Folder renamed.");
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`rename-${folder.id}`}>New name for {folder.name}</Label>
            <Input
              id={`rename-${folder.id}`}
              name="name"
              defaultValue={folder.name}
              required
              maxLength={80}
              className="w-64"
              autoFocus
            />
          </div>
          <Button type="submit" variant="outline" disabled={pending}>
            Save name
          </Button>
        </form>
      )}
      {lessons.length > 0 ? (
        <LessonList lessons={lessons} folders={folders} pending={pending} run={run} />
      ) : (
        <p className="text-sm text-muted-foreground">This folder is empty.</p>
      )}
    </section>
  );
}

function LessonList({
  lessons,
  folders,
  pending,
  run,
}: {
  lessons: DashboardLesson[];
  folders: { id: string; name: string }[];
  pending: boolean;
  run: Run;
}) {
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {lessons.map((lesson) => (
        <li key={lesson.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate font-medium">
              <Link
                href={`/dashboard/lessons/${lesson.id}`}
                className="rounded-sm underline-offset-4 hover:underline"
              >
                {lesson.title}
              </Link>
            </p>
            <p className="text-sm text-muted-foreground">
              {lesson.interactionCount} {lesson.interactionCount === 1 ? "interaction" : "interactions"}
              {lesson.learnerCount > 0 &&
                ` · ${lesson.learnerCount} ${lesson.learnerCount === 1 ? "learner attempt" : "learner attempts"}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={lesson.status === "PUBLISHED" ? "default" : "secondary"}>
              {lesson.status === "PUBLISHED" ? "Published" : "Draft"}
            </Badge>
            <Link
              href={`/dashboard/lessons/${lesson.id}`}
              className="text-sm font-medium text-primary underline underline-offset-4"
              aria-label={`Edit ${lesson.title}`}
            >
              Edit
            </Link>
            <Link
              href={`/dashboard/lessons/${lesson.id}/grades`}
              className="text-sm font-medium text-primary underline underline-offset-4"
              aria-label={`Grades for ${lesson.title}`}
            >
              Grades
            </Link>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              aria-label={`Preview ${lesson.title} as a learner`}
              onClick={() => run(() => previewLesson(lesson.id))}
            >
              Preview
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              aria-label={`Copy ${lesson.title}`}
              onClick={() => run(() => copyLesson(lesson.id), `Copied ${lesson.title}.`)}
            >
              Copy
            </Button>
            <MoveLesson lesson={lesson} folders={folders} pending={pending} run={run} />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              aria-label={`Remove ${lesson.title}`}
              onClick={() => {
                const message =
                  lesson.learnerCount > 0
                    ? `Remove "${lesson.title}" from your dashboard? Learner answers and scores are kept.`
                    : `Delete "${lesson.title}"? This cannot be undone.`;
                if (window.confirm(message))
                  run(
                    thenFocusMain(() => removeLesson(lesson.id)),
                    `Removed ${lesson.title}.`,
                  );
              }}
            >
              Remove
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A folder picker with its own Move button, so arrowing through the list changes nothing. */
function MoveLesson({
  lesson,
  folders,
  pending,
  run,
}: {
  lesson: DashboardLesson;
  folders: { id: string; name: string }[];
  pending: boolean;
  run: Run;
}) {
  const [target, setTarget] = useState(lesson.folderId ?? "");
  if (folders.length === 0) return null;
  return (
    <>
      <label className="sr-only" htmlFor={`move-${lesson.id}`}>
        Folder for {lesson.title}
      </label>
      <select
        id={`move-${lesson.id}`}
        className={selectClass}
        value={target}
        disabled={pending}
        onChange={(event) => setTarget(event.target.value)}
      >
        <option value="">Not in a folder</option>
        {folders.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </select>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={pending || target === (lesson.folderId ?? "")}
        aria-label={`Move ${lesson.title}`}
        onClick={() => run(() => moveLesson(lesson.id, target || null), `Moved ${lesson.title}.`)}
      >
        Move
      </Button>
    </>
  );
}
