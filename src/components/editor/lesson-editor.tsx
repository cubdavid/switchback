"use client";

import { hasUnsaved, SAVED, type SaveState, saveStatusText, worstState } from "@/lib/editor/autosave";
import type { SaveResult } from "./use-auto-save";
import { thenFocusMain } from "@/lib/focus";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import {
  addCaptions,
  addClip,
  moveClip,
  moveInteraction,
  previewLesson,
  removeCaptions,
  removeClip,
  removeInteraction,
  saveClip,
  saveInteraction,
  saveLesson,
  setClipDuration,
  setCopyLink,
  setStatus,
} from "@/app/dashboard/actions";
import { createVideo, type VideoController } from "@/components/player/video";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { type InteractionDraft, newDraft } from "@/lib/editor/defaults";
import type { EditorLesson, LessonResult } from "@/lib/editor/types";
import { htmlToText } from "@/lib/html-text";
import { INTERACTION_LABELS, type InteractionTypeName } from "@/lib/interactions/schema";
import { formatTimestamp } from "@/lib/time";
import { ClipPanel } from "./clip-panel";
import { InteractionForm } from "./interaction-form";
import { NotesAdmin } from "./notes-admin";
import { SettingsPanel } from "./settings-panel";
import type { CanvasInfo } from "@/components/canvas/send-to-canvas";
import { type AiInfo, AiDraftsPanel } from "./ai-drafts-panel";
import { SharePanel } from "./share-panel";
import { Timeline } from "./timeline";

const TYPES = Object.keys(INTERACTION_LABELS) as InteractionTypeName[];
const SECTIONS = [
  { key: "build", label: "Build" },
  { key: "ai", label: "AI drafts" },
  { key: "notes", label: "Class notes" },
  { key: "settings", label: "Settings" },
  { key: "share", label: "Share" },
] as const;
type Section = (typeof SECTIONS)[number]["key"];

const selectClass =
  "h-9 rounded-lg border border-input bg-card px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const UNSAVED = "You have unsaved changes to this interaction. Discard them?";
const NOT_SAVED =
  "Your last change has a problem and is not saved. The reason is under the lesson title. Leave and drop that change?";

type Props = {
  initial: EditorLesson;
  fakePlayer: boolean;
  origin: string;
  canvas: CanvasInfo;
  ai: AiInfo;
};

export function LessonEditor({ initial, fakePlayer, origin, canvas, ai }: Props) {
  const [lesson, setLesson] = useState(initial);
  const [section, setSection] = useState<Section>("build");
  const [clipId, setClipId] = useState(initial.clips[0]?.id ?? "");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<{ draft: InteractionDraft; key: number } | null>(null);
  const [newType, setNewType] = useState<InteractionTypeName>("MULTIPLE_CHOICE");
  const [newVideo, setNewVideo] = useState("");
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);

  // Auto-save: one status line for the three parts that save themselves.
  const [saves, setSaves] = useState<Record<"settings" | "clip" | "interaction", SaveState>>({
    settings: SAVED,
    clip: SAVED,
    interaction: SAVED,
  });
  const saveState = worstState(Object.values(saves));
  const unsavedRef = useRef(false);
  useEffect(() => {
    unsavedRef.current = hasUnsaved(Object.values(saves));
  });
  const flushFormRef = useRef<(() => Promise<boolean>) | null>(null);
  /** Every open form that saves itself. The editor flushes them all before it moves on. */
  const flushers = useRef(new Set<() => Promise<boolean>>());
  const registerFlush = useCallback((flush: () => Promise<boolean>) => {
    flushers.current.add(flush);
    return () => void flushers.current.delete(flush);
  }, []);
  const removedRef = useRef(new Set<string>());
  const track = (part: keyof typeof saves) => (state: SaveState) =>
    setSaves((old) =>
      old[part].kind === state.kind && state.kind !== "error" ? old : { ...old, [part]: state },
    );
  /** Saves without touching focus or the open form. The fresh lesson updates the lists. */
  const quiet = async (work: () => Promise<LessonResult>): Promise<SaveResult> => {
    const result = await work();
    if (!result.ok) return result;
    setLesson(result.lesson);
    return { ok: true };
  };

  const dirtyRef = useRef(false);
  const keyRef = useRef(0);
  const mountRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<VideoController | null>(null);
  const timeRef = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  const clip = lesson.clips.find((c) => c.id === clipId) ?? lesson.clips[0];
  const clipIndex = clip ? lesson.clips.indexOf(clip) : 0;
  const items = lesson.interactions
    .filter((i) => i.clipId === clip?.id)
    .sort((a, b) => a.timeSec - b.timeSec);

  const say = (message: string) => setNotice((old) => (old === message ? `${message} ` : message));

  /** Runs a server action, takes the fresh lesson from its result and reports the outcome. */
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

  /**
   * Asked before the editor closes a form or changes what is on screen. A new question that was
   * never added needs a yes. Changes still waiting are saved first, and a change the server
   * refuses needs a yes before it is dropped.
   */
  const canLeave = async (): Promise<boolean> => {
    if (dirtyRef.current) return window.confirm(UNSAVED);
    const saved = await Promise.all([...flushers.current].map((flush) => flush()));
    return saved.every(Boolean) || window.confirm(NOT_SAVED);
  };
  const open = (draft: InteractionDraft | null) => {
    dirtyRef.current = false;
    setFormError(null);
    setEditing(draft ? { draft, key: ++keyRef.current } : null);
  };

  // Warn before a reload or a closed tab throws away an unsaved interaction.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirtyRef.current || unsavedRef.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  // Move focus to the form when an interaction opens.
  useEffect(() => {
    if (editing) headingRef.current?.focus();
  }, [editing?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // The preview video for the chosen part. The provider's own controls stay as they are.
  const clipKey = clip ? `${clip.id}:${clip.provider}:${clip.videoRef}` : "";
  const lessonId = lesson.id;
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || !clip || section !== "build") return;
    let cancelled = false;
    let controller: VideoController | null = null;
    let timer = 0;
    setDuration(clip.durationSec);
    setCurrentTime(clip.startSec);
    timeRef.current = clip.startSec;
    setVideoError(null);
    createVideo(
      mount,
      {
        provider: fakePlayer ? "FAKE" : clip.provider,
        videoRef: clip.videoRef,
        startSec: clip.startSec,
        title: `Video: ${clip.title || lesson.title}`,
        durationSec: clip.durationSec,
      },
      { onError: setVideoError },
    )
      .then((video) => {
        if (cancelled) return video.destroy();
        controller = video;
        videoRef.current = video;
        let reported = false;
        timer = window.setInterval(async () => {
          const [time, length] = await Promise.all([video.getCurrentTime(), video.getDuration()]);
          if (cancelled) return;
          timeRef.current = time;
          setCurrentTime(time);
          if (length > 0 && !reported) {
            reported = true;
            setDuration(length);
            // Remember the length so trims and timestamps validate against it.
            if (clip.durationSec === null || Math.abs(clip.durationSec - length) > 1) {
              void setClipDuration(lessonId, clip.id, length).catch(() => undefined);
              setLesson((l) => ({
                ...l,
                clips: l.clips.map((c) => (c.id === clip.id ? { ...c, durationSec: length } : c)),
              }));
            }
          }
        }, 250);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setVideoError(reason instanceof Error ? reason.message : "The video did not load.");
      });
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      controller?.destroy();
      if (videoRef.current === controller) videoRef.current = null;
    };
  }, [clipKey, section, fakePlayer, lessonId]); // eslint-disable-line react-hooks/exhaustive-deps

  const getVideoTime = useCallback(
    () => (videoRef.current ? Math.round(timeRef.current * 10) / 10 : null),
    [],
  );
  const seek = (seconds: number) => {
    videoRef.current?.seekTo(seconds);
    timeRef.current = seconds;
    setCurrentTime(seconds);
  };

  async function select(id: string) {
    const found = lesson.interactions.find((i) => i.id === id);
    if (!found || (editing?.draft.id !== id && !(await canLeave()))) return;
    if (editing?.draft.id !== id) open(found);
    videoRef.current?.pause();
    seek(found.timeSec);
  }

  async function move(id: string, seconds: number) {
    if (editing?.draft.id === id && !(await canLeave())) return;
    const reopen = editing?.draft.id === id;
    run(
      async () => {
        // A change still waiting to save goes first, so it does not undo the move.
        if (reopen) await flushFormRef.current?.();
        return moveInteraction(lesson.id, id, seconds);
      },
      `Moved to ${formatTimestamp(seconds)}.`,
      (fresh) => {
        if (reopen) open(fresh.interactions.find((i) => i.id === id) ?? null);
      },
    );
  }

  async function add() {
    if (!clip || !(await canLeave())) return;
    videoRef.current?.pause();
    const end = clip.endSec ?? duration ?? Number.POSITIVE_INFINITY;
    const at = Math.min(end, Math.max(clip.startSec, Math.round(timeRef.current * 10) / 10));
    open(newDraft(newType, clip.id, at));
    dirtyRef.current = true;
  }

  async function changeSection(next: Section) {
    if (next === section || !(await canLeave())) return;
    open(null);
    setSection(next);
  }

  async function changeClip(id: string) {
    if (id === clipId || !(await canLeave())) return;
    open(null);
    setClipId(id);
  }

  if (!clip) return <p>This lesson has no video.</p>;
  const partName = (index: number) => `Part ${index + 1}`;

  return (
    <div className="flex flex-col gap-6">
      <div role="status" aria-live="polite" className="sr-only" data-testid="editor-notice">
        {notice}
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">{lesson.title}</h1>
          <p
            role="status"
            data-testid="save-status"
            data-state={saveState.kind}
            className="flex items-center gap-1.5 text-sm text-muted-foreground data-[state=error]:font-medium data-[state=error]:text-destructive"
          >
            <span
              aria-hidden="true"
              className={`size-2 rounded-full ${
                saveState.kind === "saved"
                  ? "bg-primary"
                  : saveState.kind === "error"
                    ? "bg-destructive"
                    : "bg-accent"
              }`}
            />
            {saveStatusText(saveState)}
          </p>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Badge variant={lesson.status === "PUBLISHED" ? "default" : "secondary"}>
              {lesson.status === "PUBLISHED" ? "Published" : "Draft"}
            </Badge>
            {lesson.learnerCount > 0 && (
              <span>
                {lesson.learnerCount} {lesson.learnerCount === 1 ? "learner has" : "learners have"} started
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/dashboard/lessons/${lesson.id}/grades`}
            className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted"
          >
            Grades
          </Link>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={async () => {
              if (!(await canLeave())) return;
              dirtyRef.current = false;
              startTransition(async () => {
                const result = await previewLesson(lesson.id);
                if (result && !result.ok) setError(result.error);
              });
            }}
          >
            Preview as learner
          </Button>
          {lesson.status === "DRAFT" && (
            <Button
              type="button"
              disabled={pending}
              onClick={() => run(() => setStatus(lesson.id, "PUBLISHED"), "Lesson published.")}
            >
              Publish
            </Button>
          )}
        </div>
      </div>

      <nav aria-label="Editor sections" className="flex flex-wrap gap-1 border-b">
        {SECTIONS.map((s) => (
          <button
            key={s.key}
            type="button"
            aria-current={section === s.key ? "page" : undefined}
            onClick={() => changeSection(s.key)}
            className={`-mb-px rounded-t-md border-b-2 px-4 py-2 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${
              section === s.key
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {s.label}
          </button>
        ))}
      </nav>

      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      )}

      {section === "settings" && (
        <SettingsPanel
          registerFlush={registerFlush}
          lesson={lesson}
          busy={pending}
          autoSave={(input) => quiet(() => saveLesson(lesson.id, input))}
          onSaveState={track("settings")}
        />
      )}

      {/* Kept mounted, so drafts, options and a pasted answer survive a visit to another section. */}
      <div hidden={section !== "ai"}>
        <AiDraftsPanel
          lesson={lesson}
          ai={ai}
          onAdded={(next, savedId, edit) => {
            setLesson(next);
            const saved = next.interactions.find((i) => i.id === savedId);
            if (!edit || !saved) return;
            setClipId(saved.clipId);
            setSection("build");
            open(saved);
          }}
        />
      </div>

      {section === "notes" && (
        <NotesAdmin
          lessonId={lesson.id}
          aiReady={ai.ready}
          aiLimit={ai.limit}
          manyClips={lesson.clips.length > 1}
        />
      )}

      {section === "share" && (
        <SharePanel
          lesson={lesson}
          origin={origin}
          canvas={canvas}
          busy={pending}
          onStatus={(status) =>
            run(
              () => setStatus(lesson.id, status),
              status === "PUBLISHED" ? "Lesson published." : "Lesson returned to draft.",
            )
          }
          onCopyLink={(enabled) =>
            run(
              () => setCopyLink(lesson.id, enabled),
              enabled ? "Copy link created." : "Copy link turned off.",
            )
          }
          onNotice={say}
        />
      )}

      {section === "build" && (
        <div className="flex flex-col gap-6">
          <section aria-labelledby="parts-heading" className="flex flex-col gap-3">
            <h2 id="parts-heading" className="text-lg font-semibold">
              Video parts
            </h2>
            <ul className="flex flex-wrap gap-2">
              {lesson.clips.map((c, index) => (
                <li key={c.id}>
                  <Button
                    type="button"
                    size="sm"
                    variant={c.id === clip.id ? "default" : "outline"}
                    aria-pressed={c.id === clip.id}
                    onClick={() => changeClip(c.id)}
                  >
                    {partName(index)}
                    {c.title ? `: ${c.title}` : ""}
                  </Button>
                </li>
              ))}
            </ul>
            {lesson.clips.length > 1 && (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending || clipIndex === 0}
                  onClick={async () => {
                    if (!(await canLeave())) return;
                    open(null);
                    run(() => moveClip(lesson.id, clip.id, -1), `${partName(clipIndex)} moved earlier.`);
                  }}
                >
                  Move this part earlier
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending || clipIndex === lesson.clips.length - 1}
                  onClick={async () => {
                    if (!(await canLeave())) return;
                    open(null);
                    run(() => moveClip(lesson.id, clip.id, 1), `${partName(clipIndex)} moved later.`);
                  }}
                >
                  Move this part later
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={async () => {
                    if (!(await canLeave())) return;
                    if (
                      !window.confirm(`Remove ${partName(clipIndex)} and its interactions from the lesson?`)
                    )
                      return;
                    open(null);
                    run(
                      thenFocusMain(() => removeClip(lesson.id, clip.id)),
                      `${partName(clipIndex)} removed.`,
                      (fresh) => setClipId(fresh.clips[0]?.id ?? ""),
                    );
                  }}
                >
                  Remove this part
                </Button>
              </div>
            )}
            <form
              className="flex flex-wrap items-end gap-2"
              noValidate
              onSubmit={async (event) => {
                event.preventDefault();
                if (!(await canLeave())) return;
                run(
                  () => addClip(lesson.id, newVideo),
                  "Video part added.",
                  (fresh) => {
                    open(null);
                    setNewVideo("");
                    setClipId(fresh.clips[fresh.clips.length - 1]?.id ?? "");
                  },
                );
              }}
            >
              <div className="flex min-w-64 flex-1 flex-col gap-1.5">
                <Label htmlFor="new-part">Add another video (YouTube or Vimeo address)</Label>
                <Input
                  id="new-part"
                  value={newVideo}
                  placeholder="https://…"
                  onChange={(event) => setNewVideo(event.target.value)}
                />
              </div>
              <Button type="submit" variant="outline" disabled={pending || !newVideo.trim()}>
                Add video part
              </Button>
            </form>
          </section>

          <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            <section
              aria-labelledby="items-heading"
              className="order-2 flex min-w-0 flex-col gap-4 lg:order-1"
            >
              <h2 id="items-heading" className="text-lg font-semibold">
                Interactions in {partName(clipIndex).toLowerCase()}
              </h2>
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
                <Button type="button" ref={addRef} onClick={add}>
                  Add at {formatTimestamp(currentTime)}
                </Button>
              </div>

              {items.length === 0 ? (
                <p className="rounded-lg border border-dashed px-3 py-4 text-sm text-muted-foreground">
                  No interactions yet. Play the video to the right moment, pick a type and choose Add.
                </p>
              ) : (
                <ol className="flex flex-col gap-2">
                  {items.map((item) => {
                    const active = editing?.draft.id === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          aria-current={active ? "true" : undefined}
                          onClick={() => select(item.id)}
                          className={`flex w-full items-baseline gap-3 rounded-lg border px-3 py-2 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${
                            active ? "border-primary bg-primary/10" : "bg-card hover:bg-muted"
                          }`}
                        >
                          <span className="font-mono tabular-nums">{formatTimestamp(item.timeSec)}</span>
                          <span className="font-medium">{INTERACTION_LABELS[item.type]}</span>
                          <span className="min-w-0 flex-1 truncate text-muted-foreground">
                            {htmlToText(item.prompt)}
                          </span>
                          {item.responseCount > 0 && (
                            <span className="text-muted-foreground">{item.responseCount} answered</span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}

              {editing && (
                <div className="surface p-4">
                  <InteractionForm
                    key={editing.key}
                    initial={editing.draft}
                    clips={lesson.clips}
                    responseCount={
                      lesson.interactions.find((i) => i.id === editing.draft.id)?.responseCount ?? 0
                    }
                    saving={pending}
                    error={formError}
                    getVideoTime={getVideoTime}
                    headingRef={headingRef}
                    onDirty={() => {
                      // A saved question saves itself. Only a new one can be lost.
                      if (!editing.draft.id) dirtyRef.current = true;
                    }}
                    autoSave={async (draft) => {
                      if (draft.id && removedRef.current.has(draft.id)) return { ok: true };
                      return quiet(() => saveInteraction(lesson.id, draft));
                    }}
                    onSaveState={track("interaction")}
                    flushRef={flushFormRef}
                    registerFlush={registerFlush}
                    onCancel={async () => {
                      if (!(await canLeave())) return;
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
                        say(draft.id ? "Interaction saved." : "Interaction added.");
                        const savedId = "savedId" in result ? result.savedId : draft.id;
                        open(result.lesson.interactions.find((i) => i.id === savedId) ?? null);
                      });
                    }}
                    onRemove={
                      editing.draft.id
                        ? () => {
                            const id = editing.draft.id;
                            if (!id || !window.confirm("Remove this interaction from the lesson?")) return;
                            removedRef.current.add(id);
                            track("interaction")(SAVED);
                            run(
                              () => removeInteraction(lesson.id, id),
                              "Interaction removed.",
                              () => {
                                open(null);
                                addRef.current?.focus();
                              },
                              (message) => {
                                // Still there: let its changes save again.
                                removedRef.current.delete(id);
                                setFormError(message);
                              },
                            );
                          }
                        : null
                    }
                  />
                </div>
              )}
            </section>

            <section
              aria-labelledby="video-heading"
              className="order-1 flex min-w-0 flex-col gap-4 lg:order-2"
            >
              <h2 id="video-heading" className="sr-only">
                Video and timeline
              </h2>
              <div ref={mountRef} className="aspect-video w-full overflow-hidden rounded-lg bg-black" />
              {videoError && (
                <p role="alert" className="rounded-md border border-destructive bg-card px-3 py-2 text-sm">
                  {videoError}
                </p>
              )}
              <Timeline
                clip={clip}
                duration={duration}
                interactions={items}
                selectedId={editing?.draft.id ?? null}
                currentTime={currentTime}
                onSeek={seek}
                onSelect={select}
                onMove={move}
              />
              <ClipPanel
                key={clip.id}
                registerFlush={registerFlush}
                clip={clip}
                duration={duration}
                busy={pending}
                getVideoTime={getVideoTime}
                autoSave={(input) => quiet(() => saveClip(lesson.id, clip.id, input))}
                onSaveState={track("clip")}
                onAddCaptions={(input) =>
                  run(() => addCaptions(lesson.id, clip.id, input), "Captions uploaded.")
                }
                onRemoveCaptions={(trackId) =>
                  run(() => removeCaptions(lesson.id, trackId), "Captions removed.")
                }
                onError={setError}
              />
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
