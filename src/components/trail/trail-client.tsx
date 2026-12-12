"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { leaveLesson } from "@/app/l/[slug]/actions";
import { joinTrail, markPageRead, startTrail } from "@/app/t/[slug]/actions";
import { announceProgress } from "@/components/player/scorm-bridge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// The small interactive pieces of the learner's Trail page.

const TOKEN_KEY = "sb_learner_token";
const alertClass = "rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium";

async function leave() {
  await leaveLesson().catch(() => undefined);
  try {
    window.sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage is blocked, so there is nothing to clear.
  }
  window.location.reload();
}

/** Name and email form for a new learner, or a start button for one who is already known. */
export function TrailJoin({
  slug,
  learnerName,
  fromLms = false,
}: {
  slug: string;
  learnerName: string | null;
  /** The LMS verified who this is. "Start as someone else" is not offered. */
  fromLms?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // True once the server accepted the form. If the form still shows after that, the browser
  // did not keep the cookie that remembers the learner.
  const [joined, setJoined] = useState(false);

  if (learnerName) {
    return (
      <section
        aria-labelledby="join-heading"
        className="flex max-w-md flex-col gap-3 rounded-lg border bg-card p-4"
      >
        <h2 id="join-heading" className="text-base font-semibold">
          Welcome back, {learnerName}
        </h2>
        {error && (
          <p role="alert" className={alertClass}>
            {error}
          </p>
        )}
        <Button
          type="button"
          className="self-start"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await startTrail(slug).catch(() => null);
              if (!result?.ok) return setError(result?.error ?? "Something went wrong. Try again.");
              router.refresh();
            })
          }
        >
          {pending ? "Starting…" : "Start the Trail"}
        </Button>
        {!fromLms && (
          <p className="text-sm text-muted-foreground">
            <NotYou name={learnerName} />
          </p>
        )}
      </section>
    );
  }

  return (
    <section
      aria-labelledby="join-heading"
      className="flex max-w-md flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <h2 id="join-heading" className="text-base font-semibold">
        Start the Trail
      </h2>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setError(null);
          startTransition(async () => {
            const result = await joinTrail(slug, {
              name: String(data.get("name") ?? ""),
              email: String(data.get("email") ?? ""),
            }).catch(() => null);
            if (!result) return setError("Something went wrong. Try again.");
            if (!result.ok) return setError(result.error);
            try {
              window.sessionStorage.setItem(TOKEN_KEY, result.token);
            } catch {
              // Storage is blocked. The cookie still works where cookies are allowed.
            }
            setJoined(true);
            router.refresh();
          });
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="learner-name">Your name</Label>
          <Input id="learner-name" name="name" autoComplete="name" required maxLength={120} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="learner-email">Email</Label>
          <Input
            id="learner-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            aria-describedby="learner-email-help"
          />
          <p id="learner-email-help" className="text-sm text-muted-foreground">
            Your instructor uses your name and email to match your answers and score to you.{" "}
            <a href="/privacy" target="_blank" rel="noopener" className="underline underline-offset-4">
              Privacy (opens in a new tab)
            </a>
          </p>
        </div>
        {error && (
          <p role="alert" className={alertClass}>
            {error}
          </p>
        )}
        {joined && !pending && !error && (
          <p role="alert" className={alertClass} data-testid="cookie-notice">
            Your browser did not keep you signed in. This Trail needs cookies. Allow cookies for this site, or{" "}
            <a href={`/t/${slug}`} target="_blank" rel="noopener" className="underline underline-offset-4">
              open the Trail in a new tab
            </a>
            , then start again.
          </p>
        )}
        <Button type="submit" className="self-start" disabled={pending}>
          {pending ? "Starting…" : "Start"}
        </Button>
      </form>
    </section>
  );
}

// The section a learner last had open. Kept outside React so the heading knows when the
// learner moved to a different section, even if the page rebuilt the heading.
let lastLegId: string | null = null;

/**
 * The heading of the open section. Moving to another section moves keyboard and screen reader
 * focus here, so the new section is announced. The first page load leaves focus alone.
 */
export function SectionHeading({ legId, children }: { legId: string; children: React.ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (lastLegId !== null && lastLegId !== legId) ref.current?.focus();
    lastLegId = legId;
  }, [legId]);
  return (
    <h2
      ref={ref}
      tabIndex={-1}
      className="rounded-sm text-lg font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {children}
    </h2>
  );
}

export function NotYou({ name }: { name: string }) {
  return (
    <button type="button" onClick={leave} className="font-medium text-primary underline underline-offset-4">
      Not {name}? Start as someone else
    </button>
  );
}

/** The button under a text page. Marks the page as read, then moves on. */
export function MarkRead({ slug, legId, nextHref }: { slug: string; legId: string; nextHref: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      {error && (
        <p role="alert" className={alertClass}>
          {error}
        </p>
      )}
      <Button
        type="button"
        className="self-start"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result = await markPageRead(slug, legId).catch(() => null);
            if (!result?.ok) return setError(result?.error ?? "Something went wrong. Try again.");
            announceProgress();
            router.push(nextHref);
            router.refresh();
          })
        }
      >
        {pending ? "Saving…" : "Mark as read and continue"}
      </Button>
    </div>
  );
}
