"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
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
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuLabel,
  MenuLinkItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import {
  CLOSED_KEY,
  LOOSE,
  parseClosed,
  pruneClosed,
  toggleAll,
  toggleClosed,
} from "@/lib/dashboard/folders";
import type { DashboardData, DashboardLesson } from "@/lib/editor/types";
import { thenFocusMain } from "@/lib/focus";
import { MAX_LESSON_FILE_BYTES } from "@/lib/lesson/transfer";

// The instructor's lessons, grouped in folders that open and close. A lesson moves to a folder
// by dragging its row, or from its "More" menu (the keyboard and touch way). Secondary actions
// live in that menu so a row shows only what an instructor reaches for every day.

const selectClass =
  "h-9 rounded-lg border border-input bg-card px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const DRAG_TYPE = "application/x-switchback-lesson";
const OOPS = "Something went wrong. Try again.";

type Folder = { id: string; name: string };
type Run = (work: () => Promise<{ ok: boolean; error?: string }>, done?: string) => void;
type Panel = "lesson" | "folder" | null;

// ---------- Which folders are closed (kept in this browser) ----------

const EVENT = "sb-folders";
function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
const readClosed = () => {
  try {
    return window.localStorage.getItem(CLOSED_KEY) ?? "";
  } catch {
    return "";
  }
};
function writeClosed(next: string[]) {
  try {
    window.localStorage.setItem(CLOSED_KEY, JSON.stringify(next));
  } catch {
    // Storage is blocked. Folders still open and close until the page reloads.
  }
  window.dispatchEvent(new Event(EVENT));
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={`size-4 shrink-0 text-muted-foreground transition-transform duration-200 ${open ? "rotate-90" : ""}`}
    >
      <path
        d="M6 3.5 10.5 8 6 12.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Grip() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/70">
      {[4, 8, 12].flatMap((y) =>
        [6, 10].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.1" fill="currentColor" />),
      )}
    </svg>
  );
}

function Dots() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4">
      {[3.5, 8, 12.5].map((x) => (
        <circle key={x} cx={x} cy="8" r="1.3" fill="currentColor" />
      ))}
    </svg>
  );
}

export function DashboardView({ data }: { data: DashboardData }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [panel, setPanel] = useState<Panel>(data.lessons.length === 0 ? "lesson" : null);
  const [dragging, setDragging] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const stored = useSyncExternalStore(subscribe, readClosed, () => "");
  const closed = parseClosed(stored);

  const say = useCallback((text: string) => setNotice((old) => (old === text ? `${text} ` : text)), []);

  const run: Run = (work, done) => {
    setError(null);
    startTransition(async () => {
      const result = await work().catch(() => ({ ok: false, error: OOPS }));
      // An action that redirects resolves with nothing.
      if (!result) return;
      if (!result.ok) setError(result.error ?? OOPS);
      else if (done) say(done);
    });
  };

  const move = (lesson: DashboardLesson, folderId: string | null) => {
    if ((lesson.folderId ?? null) === folderId) return;
    const name = folderId ? (data.folders.find((f) => f.id === folderId)?.name ?? "the folder") : null;
    run(
      () => moveLesson(lesson.id, folderId),
      name ? `Moved ${lesson.title} to ${name}.` : `Moved ${lesson.title} out of its folder.`,
    );
  };

  async function importFile(file: File) {
    setError(null);
    if (file.size > MAX_LESSON_FILE_BYTES) {
      setError("This file is larger than 4 MB. Remove a caption track and export again.");
      return;
    }
    startTransition(async () => {
      try {
        const response = await fetch("/dashboard/lessons/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: await file.text(),
        });
        const result = (await response.json()) as {
          ok: boolean;
          error?: string;
          id?: string;
          title?: string;
        };
        if (!result.ok || !result.id) return setError(result.error ?? OOPS);
        say(`Imported ${result.title}. The lesson opens as a draft.`);
        router.push(`/dashboard/lessons/${result.id}`);
      } catch {
        setError(OOPS);
      }
    });
  }

  const loose = data.lessons.filter((l) => !l.folderId);
  const groupIds = [...data.folders.map((f) => f.id), LOOSE];
  const allClosed = groupIds.every((id) => closed.includes(id));
  // Forget folders that no longer exist.
  const groupKey = groupIds.join(",");
  useEffect(() => {
    const now = parseClosed(readClosed());
    const kept = pruneClosed(now, groupKey.split(","));
    if (kept.length !== now.length) writeClosed(kept);
  }, [groupKey]);
  const onDropLesson = (lessonId: string, folderId: string | null) => {
    const lesson = data.lessons.find((l) => l.id === lessonId);
    if (lesson) move(lesson, folderId);
  };
  const shared = { folders: data.folders, pending, run, move, onDropLesson, dragging, setDragging };

  return (
    <div className="flex flex-col gap-5">
      <div role="status" aria-live="polite" className="sr-only" data-testid="dashboard-notice">
        {notice}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          aria-expanded={panel === "lesson"}
          onClick={() => setPanel(panel === "lesson" ? null : "lesson")}
        >
          New lesson
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => fileRef.current?.click()}>
          Import lesson
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          tabIndex={-1}
          aria-label="Lesson file to import"
          data-testid="import-file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void importFile(file);
          }}
        />
        <Button
          type="button"
          variant="outline"
          aria-expanded={panel === "folder"}
          onClick={() => setPanel(panel === "folder" ? null : "folder")}
        >
          New folder
        </Button>
        {data.folders.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            className="ml-auto"
            onClick={() => writeClosed(toggleAll(closed, groupIds))}
          >
            {allClosed ? "Open all folders" : "Close all folders"}
          </Button>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-destructive bg-card px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      )}

      {panel === "lesson" && (
        <section aria-labelledby="new-lesson" className="surface p-5">
          <h2 id="new-lesson" className="text-base font-semibold">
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
              <Input id="new-title" name="title" required maxLength={200} autoFocus />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-video">YouTube or Vimeo address</Label>
              <Input
                id="new-video"
                name="videoUrl"
                required
                placeholder="https://www.youtube.com/watch?v=…"
              />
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
      )}

      {panel === "folder" && (
        <section aria-labelledby="new-folder-heading" className="surface p-5">
          <h2 id="new-folder-heading" className="text-base font-semibold">
            New folder
          </h2>
          <form
            className="mt-3 flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const name = String(new FormData(form).get("name") ?? "");
              run(async () => {
                const result = await createFolder(name);
                if (result.ok) {
                  form.reset();
                  setPanel(null);
                }
                return result;
              }, `Folder ${name} created.`);
            }}
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="folder-name">Folder name</Label>
              <Input id="folder-name" name="name" required maxLength={80} className="w-64" autoFocus />
            </div>
            <Button type="submit" disabled={pending}>
              Create folder
            </Button>
          </form>
        </section>
      )}

      {data.lessons.length === 0 && data.folders.length === 0 && (
        <p className="text-muted-foreground">
          No lessons yet. Create your first one above, or import a lesson file from a colleague.
        </p>
      )}

      {data.folders.map((folder) => (
        <Group
          key={folder.id}
          id={folder.id}
          name={folder.name}
          folder={folder}
          lessons={data.lessons.filter((l) => l.folderId === folder.id)}
          open={!closed.includes(folder.id)}
          onToggle={() => writeClosed(toggleClosed(closed, folder.id))}
          {...shared}
        />
      ))}

      {(loose.length > 0 || data.folders.length > 0) && (
        <Group
          id={LOOSE}
          name="Not in a folder"
          folder={null}
          lessons={loose}
          open={!closed.includes(LOOSE)}
          onToggle={() => writeClosed(toggleClosed(closed, LOOSE))}
          {...shared}
        />
      )}

      {data.folders.length > 0 && data.lessons.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Drag a lesson onto a folder to move it. On a keyboard or a phone, use More, then Move to.
        </p>
      )}
    </div>
  );
}

type Shared = {
  folders: Folder[];
  pending: boolean;
  run: Run;
  move: (lesson: DashboardLesson, folderId: string | null) => void;
  onDropLesson: (lessonId: string, folderId: string | null) => void;
  dragging: string | null;
  setDragging: (id: string | null) => void;
};

/** One folder (or the "Not in a folder" group): a header that opens and closes its list. */
function Group({
  id,
  name,
  folder,
  lessons,
  open,
  onToggle,
  ...shared
}: Shared & {
  id: string;
  name: string;
  folder: Folder | null;
  lessons: DashboardLesson[];
  open: boolean;
  onToggle: () => void;
}) {
  const { pending, run, dragging } = shared;
  const [renaming, setRenaming] = useState(false);
  const [over, setOver] = useState(false);
  const menuId = `folder-menu-${id}`;
  const renameRef = useRef<HTMLInputElement>(null);
  // The menu hands focus back to its button as it closes. The name field takes it after that.
  useEffect(() => {
    if (!renaming) return;
    const timer = window.setTimeout(() => renameRef.current?.select(), 60);
    return () => window.clearTimeout(timer);
  }, [renaming]);
  const endRename = () => {
    setRenaming(false);
    window.setTimeout(() => document.getElementById(menuId)?.focus(), 0);
  };
  const headingId = `folder-${id}`;
  const bodyId = `folder-body-${id}`;
  const folderId = folder?.id ?? null;
  const dragged = dragging ? lessons.find((l) => l.id === dragging) : undefined;
  // A lesson dropped on its own folder goes nowhere, so that folder is not a target.
  const target = dragging !== null && !dragged;

  return (
    <section
      aria-labelledby={headingId}
      data-testid="folder-group"
      data-drop={target && over ? "over" : undefined}
      className="surface overflow-hidden outline-2 outline-offset-2 outline-transparent transition-[outline-color] data-[drop=over]:outline-primary"
      onDragOver={(event) => {
        // Decided from the drag itself, not from React state, which may lag a fast drag.
        if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (!over) setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        setOver(false);
        const lessonId = event.dataTransfer.getData(DRAG_TYPE);
        if (!lessonId) return;
        event.preventDefault();
        // Dropped on the folder it is already in: nothing to do.
        if (lessons.some((l) => l.id === lessonId)) return;
        shared.onDropLesson(lessonId, folderId);
      }}
    >
      <div className="flex items-center gap-1 pr-2">
        <h2 id={headingId} className="min-w-0 flex-1 text-base font-semibold">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={onToggle}
            className="flex w-full items-center gap-2.5 rounded-lg px-4 py-3.5 text-left hover:bg-muted/60"
          >
            <Chevron open={open} />
            <span className="truncate">{name}</span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              {lessons.length}
              <span className="sr-only"> {lessons.length === 1 ? "lesson" : "lessons"}</span>
            </span>
          </button>
        </h2>
        {folder && (
          <Menu>
            <MenuTrigger
              className={buttonVariants({ variant: "ghost", size: "icon" })}
              id={menuId}
              aria-label={`Folder options for ${folder.name}`}
            >
              <Dots />
            </MenuTrigger>
            <MenuContent>
              <MenuItem onClick={() => setRenaming(true)}>Rename</MenuItem>
              <MenuItem
                destructive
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
                Delete folder
              </MenuItem>
            </MenuContent>
          </Menu>
        )}
      </div>

      {renaming && folder && (
        <form
          className="flex flex-wrap items-end gap-3 border-t px-4 py-3"
          onSubmit={(event) => {
            event.preventDefault();
            const next = String(new FormData(event.currentTarget).get("name") ?? "");
            run(async () => {
              const result = await renameFolder(folder.id, next);
              if (result.ok) endRename();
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
              ref={renameRef}
            />
          </div>
          <Button type="submit" disabled={pending}>
            Save name
          </Button>
          <Button type="button" variant="ghost" onClick={endRename}>
            Cancel
          </Button>
        </form>
      )}

      <div id={bodyId} hidden={!open} className="border-t">
        {lessons.length > 0 ? (
          <ul className="divide-y">
            {lessons.map((lesson) => (
              <LessonRow key={lesson.id} lesson={lesson} {...shared} />
            ))}
          </ul>
        ) : (
          <p className="px-4 py-4 text-sm text-muted-foreground">
            {folder ? "This folder is empty. Drag a lesson here." : "Every lesson is in a folder."}
          </p>
        )}
      </div>
    </section>
  );
}

function LessonRow({
  lesson,
  folders,
  pending,
  run,
  move,
  dragging,
  setDragging,
}: Shared & { lesson: DashboardLesson }) {
  const published = lesson.status === "PUBLISHED";
  const places = [
    ...folders.filter((f) => f.id !== lesson.folderId),
    ...(lesson.folderId ? [{ id: "", name: "Not in a folder" }] : []),
  ];
  return (
    <li
      draggable={folders.length > 0}
      data-testid="lesson-row"
      data-dragging={dragging === lesson.id ? "" : undefined}
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, lesson.id);
        event.dataTransfer.setData("text/plain", lesson.title);
        event.dataTransfer.effectAllowed = "move";
        // After this event: a browser cancels a drag when the row changes during dragstart.
        window.setTimeout(() => setDragging(lesson.id), 0);
      }}
      onDragEnd={() => setDragging(null)}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 transition-opacity data-dragging:opacity-40"
    >
      {folders.length > 0 && (
        <span className="hidden cursor-grab pointer-fine:block" title="Drag to a folder">
          <Grip />
        </span>
      )}
      <div className="min-w-0 flex-1 basis-56">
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
      <div className="flex items-center gap-1.5">
        <Badge variant={published ? "default" : "secondary"}>{published ? "Published" : "Draft"}</Badge>
        <Link
          href={`/dashboard/lessons/${lesson.id}`}
          className={buttonVariants({ variant: "ghost", size: "sm" })}
          aria-label={`Edit ${lesson.title}`}
        >
          Edit
        </Link>
        <Link
          href={`/dashboard/lessons/${lesson.id}/grades`}
          className={buttonVariants({ variant: "ghost", size: "sm" })}
          aria-label={`Grades for ${lesson.title}`}
        >
          Grades
        </Link>
        <Menu>
          <MenuTrigger
            className={buttonVariants({ variant: "ghost", size: "icon" })}
            aria-label={`More for ${lesson.title}`}
          >
            <Dots />
          </MenuTrigger>
          <MenuContent>
            <MenuItem disabled={pending} onClick={() => run(() => previewLesson(lesson.id))}>
              Preview as a learner
            </MenuItem>
            <MenuItem
              disabled={pending}
              onClick={() => run(() => copyLesson(lesson.id), `Copied ${lesson.title}.`)}
            >
              Copy
            </MenuItem>
            <MenuLinkItem href={`/dashboard/lessons/${lesson.id}/export`} download>
              Export to a file
            </MenuLinkItem>
            {places.length > 0 && (
              <>
                <MenuSeparator />
                <MenuGroup>
                  <MenuLabel>Move to</MenuLabel>
                  {places.map((place) => (
                    <MenuItem
                      key={place.id}
                      disabled={pending}
                      onClick={() => move(lesson, place.id || null)}
                    >
                      {place.name}
                    </MenuItem>
                  ))}
                </MenuGroup>
              </>
            )}
            <MenuSeparator />
            <MenuItem
              destructive
              disabled={pending}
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
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </li>
  );
}
