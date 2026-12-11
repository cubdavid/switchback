"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  groupAdd,
  groupAssign,
  groupRemove,
  noteHide,
  noteRemove,
  noteReply,
  notesData,
  notesReport,
  notesReportPrompt,
} from "@/app/dashboard/note-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_NOTE_CHARS } from "@/lib/notes/notes";
import { cueClock } from "@/lib/player/transcript";
import type { ModData, ModNote, ModResult } from "@/server/notes";

// The instructor side of class notes: groups, every post with full names, hide and remove, and
// the confusion report. Learner names never go to Claude.

type Props = { lessonId: string; aiReady: boolean; aiLimit: number; manyClips: boolean };

const OOPS = "Something went wrong. Check your connection and try again.";
const fieldClass =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const selectClass =
  "h-8 max-w-full rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const card = "flex flex-col gap-3 rounded-lg border bg-card p-4";

export function NotesAdmin({ lessonId, aiReady, aiLimit, manyClips }: Props) {
  const id = useId();
  const [data, setData] = useState<ModData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [groupName, setGroupName] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [prompt, setPrompt] = useState("");
  const [report, setReport] = useState("");
  const [reportNote, setReportNote] = useState("");
  const [reportError, setReportError] = useState("");
  const [writing, setWriting] = useState(false);
  const listHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let alive = true;
    notesData(lessonId)
      .then((result) => {
        if (!alive) return;
        if (result.ok) setData(result.data);
        else setLoadError(result.error);
      })
      .catch(() => {
        if (alive) setLoadError(OOPS);
      });
    return () => {
      alive = false;
    };
  }, [lessonId]);

  async function run(work: () => Promise<ModResult>, done: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const result = await work();
      if (result.ok) {
        setData(result.data);
        setStatus(done);
        return true;
      }
      setError(result.error);
    } catch {
      setError(OOPS);
    } finally {
      setBusy(false);
    }
    return false;
  }

  if (loadError) {
    return (
      <p role="alert" className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium">
        {loadError}
      </p>
    );
  }
  if (!data) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading class notes…
      </p>
    );
  }

  const where = (clipPosition: number, timeSec: number) =>
    `${manyClips ? `Part ${clipPosition + 1}, ` : ""}${cueClock(timeSec)}`;

  async function copyPrompt() {
    setReportError("");
    setReportNote("");
    const result = await notesReportPrompt(lessonId).catch(() => ({ ok: false as const, error: OOPS }));
    if (!result.ok) return setReportError(result.error);
    setPrompt(result.prompt);
    const copied = await navigator.clipboard
      .writeText(result.prompt)
      .then(() => true)
      .catch(() => false);
    const left =
      result.included < result.total ? ` It holds ${result.included} of ${result.total} posts.` : "";
    setReportNote(
      (copied
        ? "Prompt copied. Paste it into a new Claude chat."
        : "Prompt ready. Select the text in the box and copy it by hand.") + left,
    );
  }

  async function writeReport() {
    setReportError("");
    setReportNote("Claude is writing the report. This takes up to a few minutes.");
    setWriting(true);
    const result = await notesReport(lessonId).catch(() => ({ ok: false as const, error: OOPS }));
    setWriting(false);
    if (!result.ok) {
      setReportNote("");
      return setReportError(result.error);
    }
    setReport(result.report);
    setReportNote(
      `Report ready, from ${result.included} of ${result.total} posts. It is not saved. Copy what you want to keep.`,
    );
  }

  const noteRow = (note: ModNote, parent: ModNote | null) => (
    <div className="flex min-w-0 flex-col gap-1.5">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span className="font-medium">{note.author}</span>
        {!parent && <span className="text-muted-foreground">{where(note.clipPosition, note.timeSec)}</span>}
        {!parent && note.kind === "QUESTION" && <Badge>Question</Badge>}
        {!parent && note.groupName && <Badge variant="outline">{note.groupName}</Badge>}
        {note.hidden && <Badge variant="secondary">Hidden from learners</Badge>}
        {note.orphan && <Badge variant="outline">Reply to a removed note</Badge>}
        <span className="text-muted-foreground">
          {note.votes} {note.votes === 1 ? "upvote" : "upvotes"}
        </span>
      </p>
      <p className="text-sm break-words whitespace-pre-wrap">{note.body}</p>
      <div className="flex flex-wrap gap-2">
        {!parent && (
          <Button
            type="button"
            size="sm"
            variant="outline"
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
        {!note.isInstructor && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            aria-label={`${note.hidden ? "Show" : "Hide"} the ${parent ? "reply" : "note"} from ${note.author}`}
            onClick={() =>
              run(
                () => noteHide(lessonId, note.id, !note.hidden),
                note.hidden
                  ? "Learners see the post again."
                  : "Hidden from learners. It no longer counts for points.",
              )
            }
          >
            {note.hidden ? "Show" : "Hide"}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          aria-label={`Remove the ${parent ? "reply" : "note"} from ${note.author}`}
          onClick={async () => {
            const warn = !parent && note.replies.length > 0 ? " Its replies go with it." : "";
            if (!window.confirm(`Remove this post for good?${warn}`)) return;
            const ok = await run(() => noteRemove(lessonId, note.id), "Post removed.");
            if (ok) listHeadingRef.current?.focus();
          }}
        >
          Remove
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-5" data-testid="notes-admin">
      {!data.enabled && (
        <p className="rounded-md border bg-card px-3 py-2 text-sm">
          Class notes are off for this lesson. Turn them on under Settings, in the Class notes box.
        </p>
      )}
      <p className="text-sm text-muted-foreground" data-testid="notes-summary">
        {data.counts.notes} {data.counts.notes === 1 ? "post" : "posts"} from {data.counts.learners}{" "}
        {data.counts.learners === 1 ? "learner" : "learners"}, {data.counts.questions}{" "}
        {data.counts.questions === 1 ? "question" : "questions"}.{" "}
        {data.scored
          ? `Worth ${data.points} ${data.points === 1 ? "point" : "points"} for ${data.target}.`
          : "Notes carry no points on this lesson."}
      </p>

      <div
        role="status"
        aria-live="polite"
        className="text-sm font-medium min-h-5"
        data-testid="notes-admin-status"
      >
        {status}
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      )}

      <section aria-labelledby={`${id}-spots`} className={card}>
        <h2 id={`${id}-spots`} className="text-base font-semibold">
          Where learners got stuck
        </h2>
        {data.spots.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing to show yet. Moments with the most questions and upvotes will appear here.
          </p>
        ) : (
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm" data-testid="notes-spots">
            {data.spots.map((spot) => (
              <li key={`${spot.clipPosition}-${spot.startSec}`}>
                <span className="font-medium">
                  {where(spot.clipPosition, spot.startSec)} to {cueClock(spot.endSec)}
                </span>
                : {spot.questions} {spot.questions === 1 ? "question" : "questions"}, {spot.notes}{" "}
                {spot.notes === 1 ? "note" : "notes"}, {spot.votes} {spot.votes === 1 ? "upvote" : "upvotes"}.
                {spot.sample && <span className="block text-muted-foreground">“{spot.sample}”</span>}
              </li>
            ))}
          </ol>
        )}

        <h3 className="text-sm font-semibold">AI confusion report</h3>
        <p className="text-sm text-muted-foreground">
          Claude reads the posts and tells you what confused learners and what to reteach. Switchback removes
          names, emails and mentions first. The text of the posts still leaves this site, so check your campus
          policy before you use this with a real class.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={writing} onClick={copyPrompt}>
            Copy the report prompt (free)
          </Button>
          {aiReady && (
            <Button type="button" size="sm" disabled={writing} onClick={writeReport}>
              {writing ? "Writing…" : "Write the report with Claude"}
            </Button>
          )}
        </div>
        {aiReady && (
          <p className="text-sm text-muted-foreground">
            One click uses the site&apos;s API key and costs the key&apos;s owner a few cents. Limit:{" "}
            {aiLimit} AI runs in 24 hours, shared with question drafts.
          </p>
        )}
        <div
          role="status"
          aria-live="polite"
          className="text-sm font-medium min-h-5"
          data-testid="report-status"
        >
          {reportNote}
        </div>
        {reportError && (
          <p
            role="alert"
            className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
            data-testid="report-error"
          >
            {reportError}
          </p>
        )}
        {prompt && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-prompt`}>Report prompt</Label>
            <textarea
              id={`${id}-prompt`}
              readOnly
              className={`${fieldClass} min-h-32 font-mono text-xs`}
              value={prompt}
              data-testid="report-prompt"
            />
          </div>
        )}
        {report && (
          <div className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold">Report from Claude</h3>
            <div
              className="max-h-96 overflow-y-auto rounded-lg border bg-background p-3 text-sm break-words whitespace-pre-wrap"
              tabIndex={0}
              role="region"
              aria-label="Report from Claude"
              data-testid="report-text"
            >
              {report}
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby={`${id}-groups`} className={card}>
        <h2 id={`${id}-groups`} className="text-base font-semibold">
          Groups
        </h2>
        <p className="text-sm text-muted-foreground">
          With no groups, the whole class shares one set of notes. Add groups and each learner picks one the
          first time they open the notes. A group sees only its own notes and your replies.
        </p>
        {data.groups.length > 0 && (
          <ul className="flex flex-col gap-2" data-testid="group-list">
            {data.groups.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{g.name}</span>
                <span className="text-muted-foreground">
                  {g.members} {g.members === 1 ? "learner" : "learners"}, {g.notes}{" "}
                  {g.notes === 1 ? "post" : "posts"}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  aria-label={`Remove group ${g.name}`}
                  onClick={() => {
                    if (
                      !window.confirm(`Remove the group "${g.name}"? Its learners will pick a group again.`)
                    )
                      return;
                    void run(() => groupRemove(lessonId, g.id), "Group removed.");
                  }}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            if (await run(() => groupAdd(lessonId, groupName), "Group added.")) setGroupName("");
          }}
        >
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={`${id}-group-name`}>New group name</Label>
            <Input
              id={`${id}-group-name`}
              value={groupName}
              maxLength={60}
              onChange={(event) => setGroupName(event.target.value)}
            />
          </div>
          <Button type="submit" size="sm" disabled={busy || !groupName.trim()}>
            Add group
          </Button>
        </form>

        {data.roster.length > 0 && (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Learners and their groups">
            <table className="w-full text-left text-sm" data-testid="notes-roster">
              <caption className="sr-only">Learners, their group and their posts</caption>
              <thead>
                <tr className="border-b">
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Learner
                  </th>
                  {data.groups.length > 0 && (
                    <th scope="col" className="py-2 pr-4 font-medium">
                      Group
                    </th>
                  )}
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Notes
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Replies
                  </th>
                  {data.scored && (
                    <th scope="col" className="py-2 font-medium">
                      Points
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {data.roster.map((row) => (
                  <tr key={row.learnerId} className="border-b last:border-0">
                    <th scope="row" className="py-2 pr-4 font-normal">
                      {row.name}
                    </th>
                    {data.groups.length > 0 && (
                      <td className="py-2 pr-4">
                        <GroupCell
                          key={`${row.learnerId}-${row.groupId ?? ""}`}
                          name={row.name}
                          groupId={row.groupId}
                          groups={data.groups}
                          busy={busy}
                          onSave={(groupId) =>
                            run(
                              () => groupAssign(lessonId, row.learnerId, groupId),
                              `Group saved for ${row.name}.`,
                            )
                          }
                        />
                      </td>
                    )}
                    <td className="py-2 pr-4 tabular-nums">{row.notes}</td>
                    <td className="py-2 pr-4 tabular-nums">{row.replies}</td>
                    {data.scored && (
                      <td className="py-2 tabular-nums">
                        {row.met ? `${data.points} / ${data.points}` : `0 / ${data.points}`}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby={`${id}-posts`} className={card}>
        <h2
          id={`${id}-posts`}
          ref={listHeadingRef}
          tabIndex={-1}
          className="text-base font-semibold outline-none"
        >
          All posts
        </h2>
        <p className="text-sm text-muted-foreground">
          You see full names. Classmates see a first name and last initial. A hidden post stays here and stops
          counting for points.
        </p>
        {data.notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No posts yet.</p>
        ) : (
          <ol className="flex flex-col gap-3" data-testid="mod-list">
            {data.notes.map((note) => (
              <li key={note.id} className="flex flex-col gap-3 rounded-lg border p-3">
                {noteRow(note, null)}
                {note.replies.length > 0 && (
                  <ol
                    className="flex flex-col gap-3 border-l-2 pl-3"
                    aria-label={`Replies to ${note.author}`}
                  >
                    {note.replies.map((r) => (
                      <li key={r.id}>{noteRow(r, note)}</li>
                    ))}
                  </ol>
                )}
                {replyTo === note.id && (
                  <form
                    className="flex flex-col gap-2"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      if (await run(() => noteReply(lessonId, note.id, replyBody), "Reply posted.")) {
                        setReplyBody("");
                        setReplyTo(null);
                        listHeadingRef.current?.focus();
                      }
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
      </section>
    </div>
  );
}

/** The group picker of one roster row. Nothing is saved until the instructor presses Save. */
function GroupCell({
  name,
  groupId,
  groups,
  busy,
  onSave,
}: {
  name: string;
  groupId: string | null;
  groups: { id: string; name: string }[];
  busy: boolean;
  onSave: (groupId: string | null) => void;
}) {
  const [value, setValue] = useState(groupId ?? "");
  return (
    <span className="flex flex-wrap items-center gap-2">
      <select
        className={selectClass}
        aria-label={`Group for ${name}`}
        value={value}
        onChange={(event) => setValue(event.target.value)}
      >
        <option value="">No group yet</option>
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </select>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy || value === (groupId ?? "")}
        aria-label={`Save group for ${name}`}
        onClick={() => onSave(value || null)}
      >
        Save group
      </Button>
    </span>
  );
}
