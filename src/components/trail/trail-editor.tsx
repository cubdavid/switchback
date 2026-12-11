"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import {
  addLeg,
  moveLeg,
  previewTrail,
  removeLeg,
  saveLeg,
  saveTrail,
  setTrailStatus,
} from "@/app/dashboard/trail-actions";
import { type CanvasInfo, SendToCanvas } from "@/components/canvas/send-to-canvas";
import { RichTextEditor } from "@/components/editor/rich-text-editor";
import { ScormExport } from "@/components/scorm/scorm-export";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { embedCode } from "@/lib/canvas/canvas";
import { LEG_LABELS, LEG_TYPES, type LegTypeName, QUESTION_LEGS } from "@/lib/trail/schema";
import type { EditorLeg, EditorTrail, TrailResult } from "@/lib/trail/types";

const selectClass =
  "h-8 rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const fieldClass =
  "rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const UNSAVED = "You have unsaved changes to this section. Discard them?";

/** One line under a section's title: what is inside and what is missing. */
function legNote(leg: EditorLeg): string {
  if (leg.type === "TEXT_PAGE") return "Text to read";
  if (!leg.lesson) return leg.type === "VIDEO_LESSON" ? "No video lesson picked" : "No questions yet";
  const points = `${leg.lesson.points} ${leg.lesson.points === 1 ? "point" : "points"}`;
  const count = `${leg.lesson.questionCount} ${leg.lesson.questionCount === 1 ? "question" : "questions"}`;
  if (leg.type === "VIDEO_LESSON") {
    return `${leg.lesson.title} · ${points}${leg.lesson.status === "DRAFT" ? " · lesson is a draft" : ""}`;
  }
  return leg.lesson.questionCount === 0 ? "No questions yet" : `${count} · ${points}`;
}

export function TrailEditor({
  initial,
  origin,
  canvas,
}: {
  initial: EditorTrail;
  origin: string;
  canvas: CanvasInfo;
}) {
  const id = useId();
  const [trail, setTrail] = useState(initial);
  // Coming back from the question editor or a lesson: take the fresh data from the server.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setTrail(initial);
  }
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [inOrder, setInOrder] = useState(initial.settings.inOrder);
  const [newType, setNewType] = useState<LegTypeName>("TEXT_PAGE");
  const [newTitle, setNewTitle] = useState("");
  const [newLesson, setNewLesson] = useState(initial.lessons[0]?.id ?? "");
  const dirtyRef = useRef(false);
  const formRef = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLHeadingElement>(null);

  const say = (message: string) => setNotice((old) => (old === message ? `${message} ` : message));
  const canLeave = () => !dirtyRef.current || window.confirm(UNSAVED);
  const run = (work: () => Promise<TrailResult>, done: string, after?: (result: TrailResult) => void) => {
    setError(null);
    startTransition(async () => {
      const result = await work().catch((): TrailResult => ({
        ok: false,
        error: "Something went wrong. Try again.",
      }));
      if (!result.ok) return setError(result.error);
      setTrail(result.trail);
      say(done);
      after?.(result);
    });
  };
  const openLeg = (legId: string | null) => {
    dirtyRef.current = false;
    setOpenId(legId);
  };

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirtyRef.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  useEffect(() => {
    if (openId) formRef.current?.focus();
  }, [openId]);

  const published = trail.status === "PUBLISHED";
  const link = `${origin}/t/${trail.shareSlug}`;
  const open = trail.legs.find((l) => l.id === openId) ?? null;
  const openIndex = open ? trail.legs.indexOf(open) : -1;

  return (
    <div className="flex flex-col gap-8">
      <div role="status" aria-live="polite" className="sr-only" data-testid="editor-notice">
        {notice}
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Link href="/dashboard" className="text-sm underline underline-offset-4">
            Back to your dashboard
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{trail.title}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Badge variant={published ? "default" : "secondary"}>{published ? "Published" : "Draft"}</Badge>
            <span>Trail</span>
            {trail.learnerCount > 0 && (
              <span>
                · {trail.learnerCount} {trail.learnerCount === 1 ? "learner has" : "learners have"} started
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/dashboard/trails/${trail.id}/grades`}
            className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted"
          >
            Grades
          </Link>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => {
              if (!canLeave()) return;
              dirtyRef.current = false;
              startTransition(async () => {
                const result = await previewTrail(trail.id);
                if (result && !result.ok) setError(result.error);
              });
            }}
          >
            Preview as learner
          </Button>
          <Button
            type="button"
            variant={published ? "outline" : "default"}
            disabled={pending}
            onClick={() =>
              run(
                () => setTrailStatus(trail.id, published ? "DRAFT" : "PUBLISHED"),
                published ? "Trail returned to draft." : "Trail published.",
              )
            }
          >
            {published ? "Return to draft" : "Publish"}
          </Button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="flex flex-col gap-8">
          <section aria-labelledby={`${id}-sections`} className="flex flex-col gap-3">
            <h2
              id={`${id}-sections`}
              ref={listRef}
              tabIndex={-1}
              className="text-lg font-semibold outline-none"
            >
              Sections
            </h2>
            {trail.legs.length === 0 ? (
              <p className="rounded-lg border border-dashed px-3 py-4 text-sm text-muted-foreground">
                No sections yet. Add the first one below.
              </p>
            ) : (
              <ol className="flex flex-col gap-2">
                {trail.legs.map((leg, index) => {
                  const active = leg.id === openId;
                  const name = `section ${index + 1}, ${leg.title}`;
                  return (
                    <li key={leg.id} className="flex items-stretch gap-1">
                      <button
                        type="button"
                        aria-current={active ? "true" : undefined}
                        onClick={() => {
                          if (active || !canLeave()) return;
                          openLeg(leg.id);
                        }}
                        className={`flex min-w-0 flex-1 flex-col rounded-lg border px-3 py-2 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${
                          active ? "border-primary bg-primary/10" : "bg-card hover:bg-muted"
                        }`}
                      >
                        <span className="font-medium">
                          {index + 1}. {leg.title}
                        </span>
                        <span className="text-muted-foreground">
                          {LEG_LABELS[leg.type]} · {legNote(leg)}
                          {!leg.counts && leg.type !== "TEXT_PAGE" ? " · practice" : ""}
                        </span>
                      </button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-auto"
                        disabled={pending || index === 0}
                        aria-label={`Move ${name} up`}
                        onClick={() => {
                          if (!canLeave()) return;
                          dirtyRef.current = false;
                          run(() => moveLeg(trail.id, leg.id, -1), `Section ${index + 1} moved up.`);
                        }}
                      >
                        ↑
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-auto"
                        disabled={pending || index === trail.legs.length - 1}
                        aria-label={`Move ${name} down`}
                        onClick={() => {
                          if (!canLeave()) return;
                          dirtyRef.current = false;
                          run(() => moveLeg(trail.id, leg.id, 1), `Section ${index + 1} moved down.`);
                        }}
                      >
                        ↓
                      </Button>
                    </li>
                  );
                })}
              </ol>
            )}

            <form
              className="flex flex-col gap-3 rounded-lg border bg-card p-3"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                if (!canLeave()) return;
                run(
                  () =>
                    addLeg(trail.id, {
                      type: newType,
                      title: newTitle,
                      lessonId: newType === "VIDEO_LESSON" ? newLesson || null : null,
                    }),
                  "Section added.",
                  (result) => {
                    setNewTitle("");
                    if ("legId" in result && typeof result.legId === "string") openLeg(result.legId);
                  },
                );
              }}
            >
              <h3 className="text-sm font-semibold">Add a section</h3>
              <div className="flex flex-wrap gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${id}-type`}>Type</Label>
                  <select
                    id={`${id}-type`}
                    className={selectClass}
                    value={newType}
                    onChange={(event) => setNewType(event.target.value as LegTypeName)}
                  >
                    {LEG_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {LEG_LABELS[type]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex min-w-40 flex-1 flex-col gap-1.5">
                  <Label htmlFor={`${id}-new-title`}>
                    Section title{newType === "VIDEO_LESSON" ? " (optional)" : ""}
                  </Label>
                  <Input
                    id={`${id}-new-title`}
                    value={newTitle}
                    maxLength={200}
                    onChange={(event) => setNewTitle(event.target.value)}
                  />
                </div>
              </div>
              {newType === "VIDEO_LESSON" &&
                (trail.lessons.length === 0 ? (
                  <p className="text-sm">You have no video lessons yet. Create one on the dashboard first.</p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${id}-new-lesson`}>Video lesson</Label>
                    <select
                      id={`${id}-new-lesson`}
                      className={selectClass}
                      value={newLesson}
                      onChange={(event) => setNewLesson(event.target.value)}
                    >
                      {trail.lessons.map((lesson) => (
                        <option key={lesson.id} value={lesson.id}>
                          {lesson.title}
                          {lesson.status === "DRAFT" ? " (draft)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              <Button
                type="submit"
                variant="outline"
                className="self-start"
                disabled={pending || (newType === "VIDEO_LESSON" && trail.lessons.length === 0)}
              >
                Add section
              </Button>
            </form>
          </section>

          <section aria-labelledby={`${id}-details`} className="flex flex-col gap-3">
            <h2 id={`${id}-details`} className="text-lg font-semibold">
              Trail details
            </h2>
            <form
              className="flex flex-col gap-3"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                run(
                  () => saveTrail(trail.id, { title, description, settings: { inOrder } }),
                  "Trail details saved.",
                );
              }}
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-title`}>Trail title</Label>
                <Input
                  id={`${id}-title`}
                  value={title}
                  maxLength={200}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-description`}>Description (optional)</Label>
                <textarea
                  id={`${id}-description`}
                  className={fieldClass}
                  rows={3}
                  maxLength={2000}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                />
              </div>
              <div className="flex items-start gap-2">
                <input
                  id={`${id}-order`}
                  type="checkbox"
                  className="mt-1 size-4 accent-primary"
                  checked={inOrder}
                  onChange={(event) => setInOrder(event.target.checked)}
                />
                <div className="flex flex-col">
                  <Label htmlFor={`${id}-order`}>Complete sections in order</Label>
                  <p className="text-sm text-muted-foreground">
                    Each section opens after the learner finishes the one before.
                  </p>
                </div>
              </div>
              <Button type="submit" variant="outline" className="self-start" disabled={pending}>
                Save details
              </Button>
            </form>
          </section>

          <section aria-labelledby={`${id}-share`} className="flex flex-col gap-3">
            <h2 id={`${id}-share`} className="text-lg font-semibold">
              Give learners the Trail
            </h2>
            <p className="text-sm">
              {published
                ? "This Trail is published. Anyone with the link opens it."
                : "This Trail is a draft. Only you open it. Publish when learners should see it."}
            </p>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-link`}>Share link</Label>
              <div className="flex gap-2">
                <Input id={`${id}-link`} readOnly value={link} onFocus={(e) => e.target.select()} />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    navigator.clipboard
                      .writeText(link)
                      .then(() => say("Share link copied."))
                      .catch(() => say("Copy did not work. Select the share link and copy by hand."))
                  }
                >
                  Copy<span className="sr-only"> share link</span>
                </Button>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-embed`}>Embed code for a Canvas page</Label>
              <textarea
                id={`${id}-embed`}
                readOnly
                rows={5}
                className="rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                value={embedCode(link, trail.title, 900)}
                onFocus={(e) => e.target.select()}
              />
              <Button
                type="button"
                variant="outline"
                className="self-start"
                onClick={() =>
                  navigator.clipboard
                    .writeText(embedCode(link, trail.title, 900))
                    .then(() => say("Embed code copied."))
                    .catch(() => say("Copy did not work. Select the embed code and copy by hand."))
                }
              >
                Copy embed code
              </Button>
            </div>
          </section>

          <ScormExport
            href={`/dashboard/trails/${trail.id}/scorm`}
            published={published}
            what="Trail"
            points={canvas.points}
          />

          <SendToCanvas kind="trail" targetId={trail.id} published={published} canvas={canvas} />
        </div>

        <section aria-label="Section details" className="flex flex-col gap-4">
          {open ? (
            <LegForm
              key={open.id}
              leg={open}
              number={openIndex + 1}
              lessons={trail.lessons}
              busy={pending}
              headingRef={formRef}
              onDirty={() => {
                dirtyRef.current = true;
              }}
              canLeave={canLeave}
              onClose={() => {
                if (!canLeave()) return;
                openLeg(null);
                listRef.current?.focus();
              }}
              onSave={(input) =>
                run(
                  () => saveLeg(trail.id, open.id, input),
                  "Section saved.",
                  () => {
                    dirtyRef.current = false;
                  },
                )
              }
              onRemove={() => {
                const answered = QUESTION_LEGS.includes(open.type) && (open.lesson?.learnerCount ?? 0) > 0;
                const message = answered
                  ? `Learners have answered the questions in section ${openIndex + 1}. Removing the section takes those answers and scores out of your grades. Download the section's grades first. Remove the section?`
                  : `Remove section ${openIndex + 1} from the Trail?`;
                if (!window.confirm(message)) return;
                run(
                  () => removeLeg(trail.id, open.id),
                  "Section removed.",
                  () => {
                    openLeg(null);
                    listRef.current?.focus();
                  },
                );
              }}
            />
          ) : (
            <p className="rounded-lg border border-dashed px-3 py-6 text-sm text-muted-foreground">
              Pick a section to edit, or add a new one.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

type LegInput = { title: string; counts: boolean; html: string; lessonId: string | null };

function LegForm({
  leg,
  number,
  lessons,
  busy,
  headingRef,
  onDirty,
  canLeave,
  onClose,
  onSave,
  onRemove,
}: {
  leg: EditorLeg;
  number: number;
  lessons: EditorTrail["lessons"];
  busy: boolean;
  headingRef: React.Ref<HTMLHeadingElement>;
  onDirty: () => void;
  canLeave: () => boolean;
  onClose: () => void;
  onSave: (input: LegInput) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const [title, setTitle] = useState(leg.title);
  const [counts, setCounts] = useState(leg.counts);
  const [html, setHtml] = useState(leg.html);
  const [lessonId, setLessonId] = useState(leg.lessonId ?? "");
  const questions = QUESTION_LEGS.includes(leg.type);

  return (
    <form
      className="flex flex-col gap-4 rounded-lg border bg-card p-4"
      noValidate
      aria-labelledby={`${id}-heading`}
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ title, counts, html, lessonId: lessonId || null });
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id={`${id}-heading`}
          ref={headingRef}
          tabIndex={-1}
          className="text-base font-semibold outline-none focus-visible:underline"
        >
          Section {number}: {LEG_LABELS[leg.type]}
        </h3>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-title`}>Section title</Label>
        <Input
          id={`${id}-title`}
          value={title}
          maxLength={200}
          onChange={(event) => {
            setTitle(event.target.value);
            onDirty();
          }}
        />
      </div>

      {leg.type === "TEXT_PAGE" && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">Page text</span>
          <RichTextEditor
            label="Page text"
            value={html}
            onChange={(next) => {
              setHtml(next);
              onDirty();
            }}
          />
          <p className="text-sm text-muted-foreground">
            Learners read the page and choose Mark as read to finish the section.
          </p>
        </div>
      )}

      {leg.type === "VIDEO_LESSON" && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-lesson`}>Video lesson</Label>
          <select
            id={`${id}-lesson`}
            className={selectClass}
            value={lessonId}
            onChange={(event) => {
              setLessonId(event.target.value);
              onDirty();
            }}
          >
            {!lessons.some((l) => l.id === lessonId) && <option value="">Pick a lesson</option>}
            {lessons.map((lesson) => (
              <option key={lesson.id} value={lesson.id}>
                {lesson.title}
                {lesson.status === "DRAFT" ? " (draft)" : ""}
              </option>
            ))}
          </select>
          {leg.lessonId && (
            <Link
              href={`/dashboard/lessons/${leg.lessonId}`}
              className="self-start text-sm underline underline-offset-4"
              onClick={(event) => {
                if (!canLeave()) event.preventDefault();
              }}
            >
              Open this lesson in the editor
            </Link>
          )}
        </div>
      )}

      {questions && (
        <div className="flex flex-col gap-1.5 rounded-md border bg-muted px-3 py-3 text-sm">
          <p>{legNote(leg)}</p>
          {leg.lessonId ? (
            <Link
              href={`/dashboard/lessons/${leg.lessonId}`}
              className="self-start font-medium underline underline-offset-4"
              onClick={(event) => {
                if (!canLeave()) event.preventDefault();
              }}
            >
              Edit questions
            </Link>
          ) : (
            <p>The questions for this section were removed. Remove the section and add a new one.</p>
          )}
        </div>
      )}

      {leg.type !== "TEXT_PAGE" && (
        <div className="flex items-start gap-2">
          <input
            id={`${id}-counts`}
            type="checkbox"
            className="mt-1 size-4 accent-primary"
            checked={counts}
            onChange={(event) => {
              setCounts(event.target.checked);
              onDirty();
            }}
          />
          <div className="flex flex-col">
            <Label htmlFor={`${id}-counts`}>Counts toward the Trail score</Label>
            <p className="text-sm text-muted-foreground">
              Turn off for practice. Learners still finish the section. The points stay out of the score.
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          Save section
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onRemove}>
          Remove section
        </Button>
      </div>
    </form>
  );
}
