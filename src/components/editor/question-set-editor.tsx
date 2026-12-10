"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { moveQuestion, removeInteraction, saveInteraction, saveLesson } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { type InteractionDraft, newDraft } from "@/lib/editor/defaults";
import type { EditorLesson, LessonResult } from "@/lib/editor/types";
import { htmlToText } from "@/lib/html-text";
import { INTERACTION_LABELS, type InteractionTypeName } from "@/lib/interactions/schema";
import { InteractionForm } from "./interaction-form";

// Editor for the questions of a Trail section (quiz, discussion or reflection). No video here:
// questions show one at a time, in the order listed.

const TYPES = Object.keys(INTERACTION_LABELS) as InteractionTypeName[];
const FIRST_TYPE: Record<string, InteractionTypeName> = {
  DISCUSSION: "DISCUSSION",
  REFLECTION: "FREE_RESPONSE",
};
const KIND_LABEL: Record<string, string> = {
  QUIZ: "Quiz section",
  DISCUSSION: "Discussion section",
  REFLECTION: "Reflection section",
};
const selectClass =
  "h-8 rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const UNSAVED = "You have unsaved changes to this question. Discard them?";

export function QuestionSetEditor({ initial }: { initial: EditorLesson }) {
  const [lesson, setLesson] = useState(initial);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<{ draft: InteractionDraft; key: number } | null>(null);
  const [newType, setNewType] = useState<InteractionTypeName>(
    FIRST_TYPE[initial.trail?.legType ?? ""] ?? "MULTIPLE_CHOICE",
  );
  const dirtyRef = useRef(false);
  const keyRef = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  const say = (message: string) => setNotice((old) => (old === message ? `${message} ` : message));
  const canLeave = () => !dirtyRef.current || window.confirm(UNSAVED);
  const open = (draft: InteractionDraft | null) => {
    dirtyRef.current = false;
    setFormError(null);
    setEditing(draft ? { draft, key: ++keyRef.current } : null);
  };
  const run = (
    work: () => Promise<LessonResult>,
    done: string,
    after?: (lesson: EditorLesson) => void,
    onFail: (message: string) => void = setError,
  ) => {
    setError(null);
    setFormError(null);
    startTransition(async () => {
      const result = await work().catch((): LessonResult => ({
        ok: false,
        error: "Something went wrong. Try again.",
      }));
      if (!result.ok) return onFail(result.error);
      setLesson(result.lesson);
      say(done);
      after?.(result.lesson);
    });
  };

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirtyRef.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  useEffect(() => {
    if (editing) headingRef.current?.focus();
  }, [editing?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = lesson.interactions;
  const points = items.reduce((sum, i) => sum + i.points, 0);
  const trail = lesson.trail;

  return (
    <div className="flex flex-col gap-6">
      <div role="status" aria-live="polite" className="sr-only" data-testid="editor-notice">
        {notice}
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Link
            href={trail ? `/dashboard/trails/${trail.id}` : "/dashboard"}
            className="text-sm underline underline-offset-4"
          >
            {trail ? `Back to the Trail “${trail.title}”` : "Back to your dashboard"}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{lesson.title}</h1>
          <p className="text-sm text-muted-foreground">
            {KIND_LABEL[trail?.legType ?? ""] ?? "Questions"} · {items.length}{" "}
            {items.length === 1 ? "question" : "questions"} · {points} {points === 1 ? "point" : "points"}
          </p>
        </div>
        <Link
          href={`/dashboard/lessons/${lesson.id}/grades`}
          className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted"
        >
          Grades for this section
        </Link>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section aria-labelledby="questions-heading" className="flex flex-col gap-4">
          <h2 id="questions-heading" className="text-lg font-semibold">
            Questions
          </h2>
          <p className="text-sm text-muted-foreground">Learners see one question at a time, in this order.</p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-type">Type</Label>
              <select
                id="new-type"
                className={selectClass}
                value={newType}
                onChange={(event) => setNewType(event.target.value as InteractionTypeName)}
              >
                {TYPES.map((type) => (
                  <option key={type} value={type}>
                    {INTERACTION_LABELS[type]}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              ref={addRef}
              onClick={() => {
                if (!canLeave()) return;
                open(newDraft(newType, "", 0));
                dirtyRef.current = true;
              }}
            >
              Add question
            </Button>
          </div>

          {items.length === 0 ? (
            <p className="rounded-lg border border-dashed px-3 py-4 text-sm text-muted-foreground">
              No questions yet. Pick a type and choose Add question.
            </p>
          ) : (
            <ol className="flex flex-col gap-2">
              {items.map((item, index) => {
                const active = editing?.draft.id === item.id;
                const label = `question ${index + 1}`;
                return (
                  <li key={item.id} className="flex items-stretch gap-1">
                    <button
                      type="button"
                      aria-current={active ? "true" : undefined}
                      onClick={() => {
                        if (active || !canLeave()) return;
                        open(item);
                      }}
                      className={`flex min-w-0 flex-1 items-baseline gap-3 rounded-lg border px-3 py-2 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${
                        active ? "border-primary bg-primary/10" : "bg-card hover:bg-muted"
                      }`}
                    >
                      <span className="font-mono tabular-nums">{index + 1}.</span>
                      <span className="font-medium">{INTERACTION_LABELS[item.type]}</span>
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">
                        {htmlToText(item.prompt)}
                      </span>
                      {item.responseCount > 0 && (
                        <span className="text-muted-foreground">{item.responseCount} answered</span>
                      )}
                    </button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-auto"
                      disabled={pending || index === 0}
                      aria-label={`Move ${label} up`}
                      onClick={() => {
                        if (!canLeave()) return;
                        open(null);
                        run(() => moveQuestion(lesson.id, item.id, -1), `Question ${index + 1} moved up.`);
                      }}
                    >
                      ↑
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-auto"
                      disabled={pending || index === items.length - 1}
                      aria-label={`Move ${label} down`}
                      onClick={() => {
                        if (!canLeave()) return;
                        open(null);
                        run(() => moveQuestion(lesson.id, item.id, 1), `Question ${index + 1} moved down.`);
                      }}
                    >
                      ↓
                    </Button>
                  </li>
                );
              })}
            </ol>
          )}

          <div className="flex items-start gap-2 border-t pt-4">
            <input
              id="allow-retakes"
              type="checkbox"
              className="mt-1 size-4 accent-primary"
              checked={lesson.settings.allowRetakes}
              disabled={pending}
              onChange={(event) =>
                run(
                  () =>
                    saveLesson(lesson.id, {
                      title: lesson.title,
                      description: lesson.description,
                      folderId: lesson.folderId,
                      dueAt: lesson.dueAt,
                      settings: { ...lesson.settings, allowRetakes: event.target.checked },
                    }),
                  event.target.checked ? "Retakes turned on." : "Retakes turned off.",
                )
              }
            />
            <div className="flex flex-col">
              <Label htmlFor="allow-retakes">Let learners retake this section</Label>
              <p className="text-sm text-muted-foreground">
                A retake starts a new attempt and resets the section score.
              </p>
            </div>
          </div>
        </section>

        <section aria-label="Question details" className="flex flex-col gap-4">
          {editing ? (
            <div className="rounded-lg border bg-card p-4">
              <InteractionForm
                key={editing.key}
                initial={editing.draft}
                clips={[]}
                responseCount={lesson.interactions.find((i) => i.id === editing.draft.id)?.responseCount ?? 0}
                saving={pending}
                error={formError}
                getVideoTime={() => null}
                headingRef={headingRef}
                onDirty={() => {
                  dirtyRef.current = true;
                }}
                onCancel={() => {
                  if (!canLeave()) return;
                  open(null);
                  addRef.current?.focus();
                }}
                onSave={(draft) => {
                  setError(null);
                  setFormError(null);
                  startTransition(async () => {
                    const result = await saveInteraction(lesson.id, draft).catch(() => ({
                      ok: false as const,
                      error: "Something went wrong. Try again.",
                    }));
                    if (!result.ok) return setFormError(result.error);
                    setLesson(result.lesson);
                    say(draft.id ? "Question saved." : "Question added.");
                    const savedId = "savedId" in result ? result.savedId : draft.id;
                    open(result.lesson.interactions.find((i) => i.id === savedId) ?? null);
                  });
                }}
                onRemove={
                  editing.draft.id
                    ? () => {
                        const id = editing.draft.id;
                        if (!id || !window.confirm("Remove this question from the section?")) return;
                        run(
                          () => removeInteraction(lesson.id, id),
                          "Question removed.",
                          () => {
                            open(null);
                            addRef.current?.focus();
                          },
                          setFormError,
                        );
                      }
                    : null
                }
              />
            </div>
          ) : (
            <p className="rounded-lg border border-dashed px-3 py-6 text-sm text-muted-foreground">
              Pick a question to edit, or add a new one.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
