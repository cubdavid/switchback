"use client";

import { useId, useRef, useState } from "react";
import { deleteLearnerRecord, searchLearners } from "@/app/dashboard/data-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { LearnerRecord } from "@/server/learners";

// Find a learner by name or email and delete their record. Deleting is final, so each row asks
// once more before it acts.

const OOPS = "Something went wrong. Check your connection and try again.";

export function LearnerRecords() {
  const id = useId();
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<LearnerRecord[] | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  const [backTo, setBackTo] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  async function search() {
    setBusy(true);
    setError("");
    setStatus("");
    setConfirm(null);
    const result = await searchLearners(query).catch(() => ({ ok: false as const, error: OOPS }));
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setRows(result.learners);
    setMore(result.more);
    setStatus(
      result.learners.length === 0
        ? "No learner records match."
        : `${result.learners.length} learner ${result.learners.length === 1 ? "record" : "records"} found.`,
    );
  }

  async function remove(row: LearnerRecord) {
    setBusy(true);
    setError("");
    const result = await deleteLearnerRecord(row.id).catch(() => ({ ok: false as const, error: OOPS }));
    setBusy(false);
    setConfirm(null);
    if (!result.ok) return setError(result.error);
    setRows((list) => (list ?? []).filter((r) => r.id !== row.id));
    setStatus(
      result.removed === "record"
        ? `The record for ${row.name} is deleted.`
        : `The work of ${row.name} on your lessons is deleted. Their record stays for another instructor.`,
    );
    headingRef.current?.focus();
  }

  return (
    <section aria-labelledby={`${id}-h`} className="flex flex-col gap-4 rounded-lg border bg-card p-4">
      <h2 id={`${id}-h`} ref={headingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
        Delete a learner record
      </h2>
      <p className="text-sm text-muted-foreground">
        A student has the right to have their record removed. Deleting a record removes the learner&apos;s
        name, email, answers, scores, posts and notes from Switchback for good. A score already sent to Canvas
        stays in Canvas. Download a backup first when you need a copy.
      </p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor={`${id}-q`}>Name or email</Label>
          <Input id={`${id}-q`} value={query} maxLength={200} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Button type="submit" disabled={busy || query.trim().length < 2}>
          Find learners
        </Button>
      </form>
      <div
        role="status"
        aria-live="polite"
        className="min-h-5 text-sm font-medium"
        data-testid="records-status"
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
      {rows && rows.length > 0 && (
        <ul className="flex flex-col gap-2" data-testid="records-list">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-medium">{row.name}</span>
                <span className="break-all text-muted-foreground">{row.email ?? "no email"}</span>
                {row.fromLms && <Badge variant="outline">From the LMS</Badge>}
                {row.isPreview && <Badge variant="secondary">Instructor preview</Badge>}
              </p>
              <p className="text-muted-foreground">
                First seen {row.createdAt.slice(0, 10)}. {row.attempts}{" "}
                {row.attempts === 1 ? "attempt" : "attempts"}, {row.posts} discussion{" "}
                {row.posts === 1 ? "post" : "posts"}, {row.notes} class {row.notes === 1 ? "note" : "notes"},{" "}
                {row.trails} {row.trails === 1 ? "Trail" : "Trails"}.
              </p>
              {confirm === row.id ? (
                <p className="flex flex-wrap items-center gap-2">
                  <span id={`${id}-ask-${row.id}`}>Delete the record for {row.name} for good?</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    autoFocus
                    aria-describedby={`${id}-ask-${row.id}`}
                    disabled={busy}
                    onClick={() => remove(row)}
                  >
                    Yes, delete the record
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      setConfirm(null);
                      setBackTo(row.id);
                    }}
                  >
                    Keep it
                  </Button>
                </p>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="self-start"
                  disabled={busy}
                  aria-label={`Delete record: ${row.name}`}
                  // "Keep it" removed the focused button. Focus returns to where the person was.
                  ref={backTo === row.id ? (node) => node?.focus() : undefined}
                  onBlur={() => backTo === row.id && setBackTo(null)}
                  onClick={() => setConfirm(row.id)}
                >
                  Delete record
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {more && <p className="text-sm text-muted-foreground">More than 50 match. Type more of the name.</p>}
    </section>
  );
}
