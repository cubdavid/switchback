"use client";

import { useState, useTransition } from "react";
import { sendLtiScores } from "@/app/dashboard/lti-actions";
import { Button } from "@/components/ui/button";
import type { LtiGrades } from "@/server/lti";

type Props = { target: string; info: LtiGrades };

const people = (count: number) => `${count} ${count === 1 ? "student" : "students"}`;

/** Shown on a grades page when the lesson or Trail is linked from an LMS course through LTI. */
export function LtiSync({ target, info }: Props) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (info.links === 0) return null;

  return (
    <section aria-labelledby="lti-sync" className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <h2 id="lti-sync" className="text-lg font-semibold">
        Scores in your LMS (LTI)
      </h2>
      <p className="text-sm">
        {people(info.learners)} opened this from {info.links}{" "}
        {info.links === 1 ? "course link" : "course links"}. Scores go to the LMS gradebook when a student
        finishes and after you grade.
        {info.failed > 0 && ` The last send failed for ${people(info.failed)}.`}
      </p>
      <Button
        type="button"
        variant="outline"
        className="self-start"
        disabled={pending}
        onClick={() => {
          setError(null);
          setMessage(null);
          startTransition(async () => {
            const result = await sendLtiScores(target).catch(() => null);
            if (!result) return setError("Something went wrong. Try again.");
            if (!result.ok) return setError(result.error);
            const c = result.counts;
            const parts = [
              `Sent ${c.sent}.`,
              `Already up to date: ${c.unchanged}.`,
              `Not finished yet: ${c.waiting}.`,
              ...(c.failed ? [`Failed: ${c.failed}.`] : []),
              ...(c.left ? [`Out of time for ${c.left}. Choose the button again.`] : []),
            ];
            setMessage(parts.join(" "));
          });
        }}
      >
        {pending ? "Sending…" : "Send scores to the LMS now"}
      </Button>
      <p
        role="status"
        aria-live="polite"
        data-testid="lti-sync-result"
        className={message ? "text-sm" : "sr-only"}
      >
        {message}
      </p>
      {error && (
        <p role="alert" className="rounded-md border border-destructive px-3 py-2 text-sm font-medium">
          {error}
        </p>
      )}
    </section>
  );
}
