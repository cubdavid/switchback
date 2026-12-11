"use client";

import { thenFocusMain } from "@/lib/focus";
import Link from "next/link";
import { useState, useTransition } from "react";
import { createTrail, previewTrail, removeTrail } from "@/app/dashboard/trail-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DashboardTrail } from "@/lib/trail/types";

/** The instructor's Trails on the dashboard: create, open, preview and remove. */
export function TrailsSection({ trails }: { trails: DashboardTrail[] }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const run = (work: () => Promise<{ ok: boolean; error?: string }>, done?: string) => {
    setError(null);
    startTransition(async () => {
      const result = await work().catch(() => ({ ok: false, error: "Something went wrong. Try again." }));
      // An action that redirects resolves with nothing.
      if (!result) return;
      if (!result.ok) setError(result.error ?? "Something went wrong. Try again.");
      else if (done) setNotice((old) => (old === done ? `${done} ` : done));
    });
  };

  return (
    <section aria-labelledby="trails-heading" className="flex flex-col gap-4 border-t pt-8">
      <div role="status" aria-live="polite" className="sr-only">
        {notice}
      </div>
      <div className="flex flex-col gap-1">
        <h2 id="trails-heading" className="text-2xl font-semibold tracking-tight">
          Your Trails
        </h2>
        <p className="text-sm text-muted-foreground">
          A Trail strings text pages, video lessons, quizzes, discussions and reflections into one sequence
          with one combined score.
        </p>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      )}

      {trails.length === 0 ? (
        <p className="text-muted-foreground">No Trails yet. Create your first one below.</p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {trails.map((trail) => (
            <li key={trail.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium">
                  <Link
                    href={`/dashboard/trails/${trail.id}`}
                    className="rounded-sm underline-offset-4 hover:underline"
                  >
                    {trail.title}
                  </Link>
                </p>
                <p className="text-sm text-muted-foreground">
                  {trail.legCount} {trail.legCount === 1 ? "section" : "sections"}
                  {trail.learnerCount > 0 &&
                    ` · ${trail.learnerCount} ${trail.learnerCount === 1 ? "learner" : "learners"}`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={trail.status === "PUBLISHED" ? "default" : "secondary"}>
                  {trail.status === "PUBLISHED" ? "Published" : "Draft"}
                </Badge>
                <Link
                  href={`/dashboard/trails/${trail.id}`}
                  className="text-sm font-medium text-primary underline underline-offset-4"
                  aria-label={`Edit Trail ${trail.title}`}
                >
                  Edit
                </Link>
                <Link
                  href={`/dashboard/trails/${trail.id}/grades`}
                  className="text-sm font-medium text-primary underline underline-offset-4"
                  aria-label={`Grades for Trail ${trail.title}`}
                >
                  Grades
                </Link>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={pending}
                  aria-label={`Preview Trail ${trail.title} as a learner`}
                  onClick={() => run(() => previewTrail(trail.id))}
                >
                  Preview
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={pending}
                  aria-label={`Remove Trail ${trail.title}`}
                  onClick={() => {
                    const message =
                      trail.learnerCount > 0
                        ? `Learners have started the Trail "${trail.title}". Removing the Trail takes the combined grades and the grades of its quiz, discussion and reflection sections out of your dashboard. Download the grades first. Video lessons and their grades stay. Remove the Trail?`
                        : `Delete the Trail "${trail.title}"? Its video lessons stay on your dashboard. This cannot be undone.`;
                    if (window.confirm(message)) {
                      run(
                        thenFocusMain(() => removeTrail(trail.id)),
                        `Removed the Trail ${trail.title}.`,
                      );
                    }
                  }}
                >
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const title = String(new FormData(event.currentTarget).get("title") ?? "");
          run(() => createTrail(title));
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="new-trail-title">New Trail title</Label>
          <Input id="new-trail-title" name="title" required maxLength={200} className="w-72" />
        </div>
        <Button type="submit" variant="outline" disabled={pending}>
          Create Trail
        </Button>
      </form>
    </section>
  );
}
