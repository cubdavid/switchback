"use client";

import { useEffect, useId, useRef, useState } from "react";
import { chooseGroup, deleteNote, loadNotes, postNote, voteNote } from "@/app/l/[slug]/note-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { MAX_NOTE_CHARS, mentions, type NoteView } from "@/lib/notes/notes";
import { cueClock, spokenClock } from "@/lib/player/transcript";
import type { NotesResult, NotesState } from "@/server/notes";

// Class notes for the learner: notes and questions pinned to moments of the video, with replies
// and upvotes. The panel sits under the video. Nothing is drawn over the player.

type Props = {
  slug: string;
  /** Position of the video part on screen */
  clipPosition: number;
  /** More than one video part: notes say which part they belong to */
  manyClips: boolean;
  getToken: () => string | null;
  /** Current video time, or null while the player is not ready */
  getTime: () => Promise<number | null>;
  /** Moves the video. Returns a plain sentence when the move is refused. */
  onSeek: (sec: number) => string | null;
};

const REFRESH_MS = 30_000;
const fieldClass =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const selectClass =
  "h-8 max-w-full rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export function NotesPanel({ slug, clipPosition, manyClips, getToken, getTime, onSeek }: Props) {
  const id = useId();
  const [state, setState] = useState<NotesState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [body, setBody] = useState("");
  const [question, setQuestion] = useState(false);
  const [group, setGroup] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [mention, setMention] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const busyRef = useRef(false);
  // Counts changes made here. A background refresh that started before one is thrown away.
  const changesRef = useRef(0);

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      if (busyRef.current) return;
      const started = changesRef.current;
      loadNotes(slug, getToken())
        .then((next) => {
          if (alive && !busyRef.current && changesRef.current === started) setState(next);
        })
        // The next refresh tries again.
        .catch(() => undefined)
        .finally(() => {
          if (alive) setLoaded(true);
        });
    };
    refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [slug, getToken]);

  /** Runs one change and shows its result. Returns true when it worked. */
  async function run(work: () => Promise<NotesResult>, done: string): Promise<boolean> {
    if (busyRef.current) return false;
    busyRef.current = true;
    changesRef.current += 1;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const result = await work();
      if (result.ok) {
        setState(result.state);
        setStatus(done);
        return true;
      }
      setError(result.error);
    } catch {
      setError("Something went wrong. Check your connection and try again.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    return false;
  }

  if (!loaded || !state) {
    return loaded ? null : (
      <p className="text-sm text-muted-foreground" role="status">
        Loading class notes…
      </p>
    );
  }

  const count = state.notes.reduce((sum, n) => sum + 1 + n.replies.length, 0);

  async function post() {
    const time = (await getTime()) ?? 0;
    const ok = await run(
      () =>
        postNote(
          slug,
          { clipPosition, timeSec: time, kind: question ? "QUESTION" : "NOTE", body },
          getToken(),
        ),
      `Posted at ${spokenClock(time)}.`,
    );
    if (ok) {
      setBody("");
      setQuestion(false);
    }
  }

  async function reply(parentId: string) {
    const ok = await run(
      () => postNote(slug, { clipPosition, timeSec: 0, kind: "NOTE", body: replyBody, parentId }, getToken()),
      "Reply posted.",
    );
    if (ok) {
      setReplyBody("");
      setReplyTo(null);
      // The reply form is gone. Focus moves to the heading, not to the top of the page.
      headingRef.current?.focus();
    }
  }

  function goTo(note: NoteView) {
    const refused = onSeek(note.timeSec);
    setError(refused ?? "");
    setStatus(refused ? "" : `Moved to ${spokenClock(note.timeSec)}.`);
  }

  const noteCard = (note: NoteView, parent: NoteView | null) => {
    const top = parent ?? note;
    const here = top.clipPosition === clipPosition;
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="font-medium">{note.mine ? `${note.author} (you)` : note.author}</span>
          {note.isInstructor && <Badge variant="secondary">Instructor</Badge>}
          {!parent && note.kind === "QUESTION" && <Badge>Question</Badge>}
          {!note.mine && mentions(note.body, state.me) && <Badge variant="outline">Mentions you</Badge>}
          {!parent &&
            (here ? (
              <button
                type="button"
                className="rounded-sm text-sm font-medium text-primary underline underline-offset-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                onClick={() => goTo(note)}
              >
                Go to {cueClock(note.timeSec)}
              </button>
            ) : (
              <span className="text-muted-foreground">
                Part {note.clipPosition + 1}, {cueClock(note.timeSec)}
              </span>
            ))}
          {!parent && manyClips && here && (
            <span className="text-muted-foreground">Part {note.clipPosition + 1}</span>
          )}
        </p>
        <p className="text-sm break-words whitespace-pre-wrap">{note.body}</p>
        <div className="flex flex-wrap items-center gap-2">
          {note.mine ? (
            <span className="text-sm text-muted-foreground">
              {note.votes} {note.votes === 1 ? "upvote" : "upvotes"}
            </span>
          ) : (
            <Button
              type="button"
              size="sm"
              variant={note.voted ? "secondary" : "outline"}
              aria-pressed={note.voted}
              aria-label={`Upvote (${note.votes}): ${parent ? "reply" : "note"} from ${note.author}`}
              disabled={busy}
              onClick={() =>
                run(
                  () => voteNote(slug, note.id, !note.voted, getToken()),
                  note.voted ? "Upvote removed." : "Upvoted.",
                )
              }
            >
              Upvote ({note.votes})
            </Button>
          )}
          {!parent && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-expanded={replyTo === note.id}
              aria-label={`Reply to ${note.author}`}
              onClick={() => {
                setReplyTo(replyTo === note.id ? null : note.id);
                setReplyBody("");
              }}
            >
              Reply
            </Button>
          )}
          {note.mine &&
            // A note others replied to stays. The replies are their work.
            !(!parent && note.replies.some((r) => !r.mine)) &&
            (confirmDelete === note.id ? (
              <span className="flex flex-wrap items-center gap-2 text-sm">
                Delete this {parent ? "reply" : "note"} for good?
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  autoFocus
                  onClick={async () => {
                    const ok = await run(() => deleteNote(slug, note.id, getToken()), "Deleted.");
                    setConfirmDelete(null);
                    if (ok) headingRef.current?.focus();
                  }}
                >
                  Yes, delete
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>
                  Keep it
                </Button>
              </span>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label={`Delete your ${parent ? "reply" : "note"}`}
                onClick={() => setConfirmDelete(note.id)}
              >
                Delete
              </Button>
            ))}
        </div>
      </div>
    );
  };

  return (
    <section
      aria-labelledby={`${id}-h`}
      className="flex flex-col gap-4 rounded-lg border bg-card p-4"
      data-testid="notes-panel"
    >
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-h`} ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
          Class notes ({count})
        </h2>
        <p className="text-sm text-muted-foreground">
          Notes and questions from your class, pinned to moments in the video. Classmates see your first name
          and last initial.
        </p>
        {state.progress && (
          <p className="text-sm" data-testid="notes-progress">
            {state.progress.met
              ? `Done. You earned ${state.progress.maxScore} of ${state.progress.maxScore} points for taking part.`
              : `Worth ${state.progress.maxScore} ${state.progress.maxScore === 1 ? "point" : "points"}. Post ${state.progress.target} to earn them. So far: ${state.progress.notes} ${state.progress.notes === 1 ? "note" : "notes"} and ${state.progress.replies} ${state.progress.replies === 1 ? "reply" : "replies"}.`}
          </p>
        )}
      </div>

      <div
        role="status"
        aria-live="polite"
        className="min-h-5 text-sm text-muted-foreground"
        data-testid="notes-status"
      >
        {status}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive" data-testid="notes-error">
          {error}
        </p>
      )}

      {state.needsGroup ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!group) return;
            void run(() => chooseGroup(slug, group, getToken()), "You joined the group.").then((ok) => {
              if (ok) headingRef.current?.focus();
            });
          }}
        >
          <Label htmlFor={`${id}-group`}>Pick your group to see and post notes</Label>
          <div className="flex flex-wrap gap-2">
            <select
              id={`${id}-group`}
              className={selectClass}
              value={group}
              onChange={(event) => setGroup(event.target.value)}
            >
              <option value="">Choose a group</option>
              {state.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <Button type="submit" size="sm" disabled={busy || !group}>
              Join group
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            You pick once. Your instructor is able to move you later.
          </p>
        </form>
      ) : (
        <>
          {state.myGroupId && (
            <p className="text-sm text-muted-foreground">
              Your group: {state.groups.find((g) => g.id === state.myGroupId)?.name}. Only your group and your
              instructor see these notes.
            </p>
          )}
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void post();
            }}
          >
            <Label htmlFor={`${id}-body`}>Add a note at the current video time</Label>
            <textarea
              id={`${id}-body`}
              ref={bodyRef}
              className={fieldClass}
              rows={3}
              maxLength={MAX_NOTE_CHARS}
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={question}
                  onChange={(event) => setQuestion(event.target.checked)}
                />
                This is a question
              </label>
              {state.people.length > 0 && (
                <span className="flex flex-wrap items-center gap-2">
                  <Label htmlFor={`${id}-mention`} className="font-normal">
                    Mention a classmate
                  </Label>
                  <select
                    id={`${id}-mention`}
                    className={selectClass}
                    value={mention}
                    onChange={(event) => setMention(event.target.value)}
                  >
                    <option value="">Choose a name</option>
                    {state.people.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!mention}
                    onClick={() => {
                      setBody((text) => `${text}${text && !/\s$/.test(text) ? " " : ""}@${mention} `);
                      setMention("");
                      bodyRef.current?.focus();
                    }}
                  >
                    Insert mention
                  </Button>
                </span>
              )}
              <Button type="submit" size="sm" disabled={busy || !body.trim()}>
                Post note
              </Button>
            </div>
          </form>

          {state.notes.length === 0 ? (
            <p className="text-sm text-muted-foreground">No notes yet. Be the first to post one.</p>
          ) : (
            <ol className="flex flex-col gap-3" data-testid="notes-list">
              {state.notes.map((note) => (
                <li key={note.id} className="flex flex-col gap-3 rounded-lg border p-3">
                  {noteCard(note, null)}
                  {note.replies.length > 0 && (
                    <ol
                      className="flex flex-col gap-3 border-l-2 pl-3"
                      aria-label={`Replies to ${note.author}`}
                    >
                      {note.replies.map((r) => (
                        <li key={r.id}>{noteCard(r, note)}</li>
                      ))}
                    </ol>
                  )}
                  {replyTo === note.id && (
                    <form
                      className="flex flex-col gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void reply(note.id);
                      }}
                    >
                      <Label htmlFor={`${id}-reply-${note.id}`}>Your reply to {note.author}</Label>
                      <textarea
                        id={`${id}-reply-${note.id}`}
                        className={fieldClass}
                        rows={2}
                        maxLength={MAX_NOTE_CHARS}
                        autoFocus
                        value={replyBody}
                        onChange={(event) => setReplyBody(event.target.value)}
                      />
                      <div className="flex gap-2">
                        <Button type="submit" size="sm" disabled={busy || !replyBody.trim()}>
                          Post reply
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setReplyTo(null)}>
                          Cancel
                        </Button>
                      </div>
                    </form>
                  )}
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
