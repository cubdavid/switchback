"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { INTERACTION_LABELS, type JumpTarget } from "@/lib/interactions/schema";
import type { PublicBody, PublicInteraction } from "@/lib/player/public";
import type { DiscussionView, PollResults, PostView, ResponseView, SubmitResult } from "@/lib/player/types";

export type CardApi = {
  submit: (interactionId: string, answer: unknown) => Promise<SubmitResult>;
  pollResults: (interactionId: string) => Promise<PollResults>;
  discussion: (interactionId: string) => Promise<DiscussionView | null>;
  post: (
    interactionId: string,
    body: string,
    parentId: string | null,
  ) => Promise<{ ok: boolean; error?: string }>;
};

type Props = {
  interaction: PublicInteraction;
  /** An earlier response, when the learner is trying again */
  previous: ResponseView | undefined;
  api: CardApi;
  /** Called with the result of each successful submission, so the lesson can update scores */
  onResult: (result: Extract<SubmitResult, { ok: true }>) => void;
  onContinue: (jump: JumpTarget | null) => void;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
};

export function Rich({ html, className, id }: { html: string; className?: string; id?: string }) {
  return <div id={id} className={`rich ${className ?? ""}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

const OUTCOME_TEXT = {
  correct: "Correct",
  partial: "Partly correct",
  incorrect: "Not quite",
  pending: "Submitted. Your instructor will grade this response.",
  done: "Submitted",
} as const;

const inputClass =
  "rounded-md border border-input bg-card px-2.5 py-1.5 text-sm text-foreground disabled:opacity-60";

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function attemptsText(interaction: PublicInteraction, tries: number): string | null {
  if (!["MULTIPLE_CHOICE", "CHECK_ALL", "FILL_BLANK"].includes(interaction.type)) return null;
  if (interaction.maxAttempts === null) return "Unlimited attempts";
  const left = Math.max(0, interaction.maxAttempts - tries);
  return `${plural(left, "attempt")} left`;
}

export function InteractionCard({ interaction, previous, api, onResult, onContinue, headingRef }: Props) {
  const promptId = useId();
  const body = interaction.body;
  const [result, setResult] = useState<Extract<SubmitResult, { ok: true }> | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);

  // Form values, prefilled from the previous try.
  const prev = (previous?.answer ?? {}) as {
    choiceId?: string;
    choiceIds?: string[];
    blanks?: Record<string, string>;
  };
  const [choiceId, setChoiceId] = useState(prev.choiceId ?? "");
  const [choiceIds, setChoiceIds] = useState<string[]>(prev.choiceIds ?? []);
  const [blanks, setBlanks] = useState<Record<string, string>>(prev.blanks ?? {});
  const [text, setText] = useState("");

  const tries = result?.response.tries ?? previous?.tries ?? 0;
  const answered = result !== null && !retrying;
  const locked = answered || busy;

  async function send(answer: unknown): Promise<Extract<SubmitResult, { ok: true }> | null> {
    setBusy(true);
    setError(null);
    try {
      const r = await api.submit(interaction.id, answer);
      if (!r.ok) {
        setError(r.error);
        return null;
      }
      onResult(r);
      return r;
    } catch {
      setError("Your answer was not saved. Check your connection and try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    let answer: unknown;
    if (body.type === "MULTIPLE_CHOICE" || body.type === "POLL") {
      if (!choiceId) return setError("Choose an answer first.");
      answer = { choiceId };
    } else if (body.type === "CHECK_ALL") {
      if (choiceIds.length === 0) return setError("Choose at least one answer first.");
      answer = { choiceIds };
    } else if (body.type === "FILL_BLANK") {
      answer = { blanks };
    } else if (body.type === "FREE_RESPONSE") {
      if (!text.trim()) return setError("Write a response first.");
      answer = { text };
    } else {
      answer = {};
    }
    const r = await send(answer);
    if (!r) return;
    // Pauses, embeds and discussions have nothing to show after submitting: move on at once.
    const passThrough = ["REFLECTIVE_PAUSE", "WEB_EMBED", "DISCUSSION"].includes(body.type);
    if (passThrough && r.feedbackHtml.length === 0) return onContinue(r.jump);
    setResult(r);
    setRetrying(false);
  }

  useEffect(() => {
    if (answered) feedbackRef.current?.focus();
  }, [answered]);

  const submitLabel =
    body.type === "POLL"
      ? "Vote"
      : body.type === "REFLECTIVE_PAUSE" || body.type === "WEB_EMBED" || body.type === "DISCUSSION"
        ? "Continue"
        : "Submit";
  const attempts = attemptsText(interaction, tries);

  return (
    <section aria-labelledby={`${promptId}-heading`} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id={`${promptId}-heading`}
          ref={headingRef}
          tabIndex={-1}
          className="text-base font-semibold outline-none focus-visible:underline"
        >
          {INTERACTION_LABELS[interaction.type]}
        </h2>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {attempts && <span>{attempts}</span>}
          {interaction.points > 0 && <Badge variant="secondary">{plural(interaction.points, "point")}</Badge>}
        </div>
      </div>

      <Rich id={promptId} html={interaction.promptHtml} className="text-[0.95rem] leading-relaxed" />

      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        <Body
          body={body}
          interactionId={interaction.id}
          labelledBy={`${promptId}-heading ${promptId}`}
          locked={locked}
          choiceId={choiceId}
          setChoiceId={setChoiceId}
          choiceIds={choiceIds}
          setChoiceIds={setChoiceIds}
          blanks={blanks}
          setBlanks={setBlanks}
          text={text}
          setText={setText}
          api={api}
        />

        {error && (
          <p
            role="alert"
            className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
          >
            {error}
          </p>
        )}

        {!answered && (
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : submitLabel}
            </Button>
            {tries > 0 && (
              // Already answered once: the learner may keep that score and move on.
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => onContinue(result?.jump ?? null)}
              >
                Keep my score and continue
              </Button>
            )}
          </div>
        )}
      </form>

      {answered && result && (
        <div
          ref={feedbackRef}
          tabIndex={-1}
          className="flex flex-col gap-2 rounded-lg border bg-muted px-3 py-3 text-sm outline-none"
          data-outcome={result.outcome}
        >
          <p className="font-semibold">
            {OUTCOME_TEXT[result.outcome]}
            {result.response.score !== null && interaction.points > 0 && (
              <span className="font-normal text-muted-foreground">
                {" "}
                · {result.response.score} of {plural(interaction.points, "point")}
              </span>
            )}
          </p>
          {result.feedbackHtml.map((html, i) => (
            <Rich key={i} html={html} />
          ))}
          {body.type === "POLL" && body.showResults && (
            <PollChart interactionId={interaction.id} choices={body.choices} mine={choiceId} api={api} />
          )}
        </div>
      )}

      {answered && result && (
        <div className="flex flex-wrap gap-2">
          {result.response.canRetry && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setRetrying(true);
                setError(null);
              }}
            >
              Try again
            </Button>
          )}
          <Button type="button" onClick={() => onContinue(result.jump)}>
            Continue
          </Button>
        </div>
      )}
    </section>
  );
}

type BodyProps = {
  body: PublicBody;
  interactionId: string;
  labelledBy: string;
  locked: boolean;
  choiceId: string;
  setChoiceId: (id: string) => void;
  choiceIds: string[];
  setChoiceIds: (ids: string[]) => void;
  blanks: Record<string, string>;
  setBlanks: (b: Record<string, string>) => void;
  text: string;
  setText: (t: string) => void;
  api: CardApi;
};

function Body(p: BodyProps) {
  const { body } = p;
  const name = useId();
  switch (body.type) {
    case "MULTIPLE_CHOICE":
    case "POLL":
      return (
        <fieldset aria-labelledby={p.labelledBy} disabled={p.locked} className="flex flex-col gap-2">
          {body.choices.map((choice) => (
            <label
              key={choice.id}
              className="flex cursor-pointer items-start gap-3 rounded-lg border bg-card px-3 py-2.5 text-sm has-checked:border-primary has-checked:bg-secondary has-disabled:cursor-default"
            >
              <input
                type="radio"
                name={name}
                value={choice.id}
                checked={p.choiceId === choice.id}
                onChange={() => p.setChoiceId(choice.id)}
                className="mt-0.5 size-4 accent-primary"
              />
              <Rich html={choice.html} />
            </label>
          ))}
        </fieldset>
      );
    case "CHECK_ALL":
      return (
        <fieldset aria-labelledby={p.labelledBy} disabled={p.locked} className="flex flex-col gap-2">
          {body.choices.map((choice) => (
            <label
              key={choice.id}
              className="flex cursor-pointer items-start gap-3 rounded-lg border bg-card px-3 py-2.5 text-sm has-checked:border-primary has-checked:bg-secondary has-disabled:cursor-default"
            >
              <input
                type="checkbox"
                value={choice.id}
                checked={p.choiceIds.includes(choice.id)}
                onChange={(e) =>
                  p.setChoiceIds(
                    e.target.checked
                      ? [...p.choiceIds, choice.id]
                      : p.choiceIds.filter((id) => id !== choice.id),
                  )
                }
                className="mt-0.5 size-4 accent-primary"
              />
              <Rich html={choice.html} />
            </label>
          ))}
        </fieldset>
      );
    case "FILL_BLANK": {
      const total = body.parts.filter((part) => "blankId" in part).length;
      let n = 0;
      return (
        <div role="group" aria-labelledby={p.labelledBy} className="text-sm leading-loose">
          {body.parts.map((part, i) => {
            // The words before a blank go into its name, so the sentence is heard in forms mode.
            const before =
              i > 0 && "text" in body.parts[i - 1] ? (body.parts[i - 1] as { text: string }).text : "";
            const lead = before.trim().split(/\s+/).slice(-8).join(" ");
            return "text" in part ? (
              <span key={i}>{part.text}</span>
            ) : (
              <input
                key={i}
                type="text"
                aria-label={`Blank ${++n} of ${total}${lead ? `, after: ${lead}` : ""}`}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                disabled={p.locked}
                value={p.blanks[part.blankId] ?? ""}
                onChange={(e) => p.setBlanks({ ...p.blanks, [part.blankId]: e.target.value })}
                className={`${inputClass} mx-1 inline-block w-36 py-1`}
              />
            );
          })}
        </div>
      );
    }
    case "FREE_RESPONSE":
      return (
        <textarea
          aria-labelledby={p.labelledBy}
          rows={6}
          maxLength={20000}
          disabled={p.locked}
          value={p.text}
          onChange={(e) => p.setText(e.target.value)}
          className={`${inputClass} w-full`}
        />
      );
    case "REFLECTIVE_PAUSE":
      return body.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- instructor-supplied remote image
        <img src={body.imageUrl} alt={body.imageAlt ?? ""} className="max-w-full rounded-lg border" />
      ) : null;
    case "WEB_EMBED":
      return (
        <div className="flex flex-col gap-2">
          <iframe
            src={body.url}
            title={body.title}
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            referrerPolicy="no-referrer"
            className="h-80 w-full rounded-lg border bg-card"
          />
          <a
            href={body.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-medium text-primary underline underline-offset-4"
          >
            Open “{body.title}” in a new tab
          </a>
        </div>
      );
    case "DISCUSSION":
      return <Discussion interactionId={p.interactionId} api={p.api} />;
  }
}

/** Calls `load` now and every few seconds while the component is on screen. */
function usePolling<T>(load: () => Promise<T>, everyMs = 5000): [T | undefined, () => void] {
  const [data, setData] = useState<T>();
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  const refresh = useCallback(() => {
    loadRef
      .current()
      .then(setData)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, everyMs);
    return () => window.clearInterval(timer);
  }, [refresh, everyMs]);
  return [data, refresh];
}

export function PollChart({
  interactionId,
  choices,
  mine,
  api,
}: {
  interactionId: string;
  choices: { id: string; html: string }[];
  mine: string;
  api: CardApi;
}) {
  const [results] = usePolling(() => api.pollResults(interactionId));
  if (!results) return null;
  return (
    <div className="flex flex-col gap-2 pt-1">
      <p className="text-muted-foreground">
        Class results so far ({plural(results.total, "vote")}). Updates every few seconds.
      </p>
      <ul className="flex flex-col gap-2">
        {choices.map((choice) => {
          const count = results.counts[choice.id] ?? 0;
          const percent = results.total ? Math.round((count / results.total) * 100) : 0;
          return (
            <li key={choice.id} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3">
                <Rich html={choice.html} className={choice.id === mine ? "font-semibold" : ""} />
                <span className="shrink-0 tabular-nums">
                  {percent}%
                  {choice.id === mine && <span className="text-muted-foreground"> (your vote)</span>}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-card" aria-hidden="true">
                <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function Discussion({ interactionId, api }: { interactionId: string; api: CardApi }) {
  const [view, refresh] = usePolling(() => api.discussion(interactionId));
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<PostView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boxId = useId();

  async function post() {
    if (!draft.trim()) return setError("Write something before posting.");
    setBusy(true);
    setError(null);
    const r = await api
      .post(interactionId, draft, replyTo?.id ?? null)
      .catch(() => ({ ok: false, error: undefined }));
    setBusy(false);
    if (!r.ok) return setError(r.error ?? "Your post was not saved. Try again.");
    setDraft("");
    setReplyTo(null);
    refresh();
  }

  const posts = view?.posts ?? [];
  const top = posts.filter((x) => !x.parentId);
  const repliesTo = (id: string) => posts.filter((x) => x.parentId === id);
  const postView = (x: PostView, isReply: boolean) => (
    <li key={x.id} className={`flex flex-col gap-1 ${isReply ? "ml-5 border-l-2 pl-3" : ""}`}>
      <p className="text-sm">
        <span className="font-semibold">{x.mine ? "You" : x.authorName}</span>
        {x.isInstructor && <span className="text-muted-foreground"> (instructor)</span>}
      </p>
      <p className="text-sm whitespace-pre-wrap">{x.body}</p>
      {!isReply && (
        <button
          type="button"
          onClick={() => setReplyTo(x)}
          className="self-start text-sm font-medium text-primary underline underline-offset-4"
        >
          Reply<span className="sr-only"> to {x.mine ? "your post" : x.authorName}</span>
        </button>
      )}
    </li>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <label htmlFor={boxId} className="text-sm font-medium">
          {replyTo ? `Reply to ${replyTo.mine ? "your post" : replyTo.authorName}` : "Your post"}
        </label>
        <textarea
          id={boxId}
          rows={3}
          maxLength={5000}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className={`${inputClass} w-full`}
        />
        {error && (
          <p role="alert" className="text-sm font-medium">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={post}>
            {busy ? "Posting…" : replyTo ? "Post reply" : "Post"}
          </Button>
          {replyTo && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setReplyTo(null)}>
              Cancel reply
            </Button>
          )}
        </div>
      </div>
      <div aria-live="polite" className="flex flex-col gap-3">
        {view?.locked && (
          <p className="text-sm text-muted-foreground">Post first to see what classmates wrote.</p>
        )}
        {view && !view.locked && posts.length === 0 && (
          <p className="text-sm text-muted-foreground">No posts yet. Be the first.</p>
        )}
        {top.length > 0 && (
          <ul className="flex flex-col gap-3">
            {top.map((x) => (
              <li key={x.id} className="rounded-lg border bg-card px-3 py-2.5">
                <ul className="flex flex-col gap-3">
                  {postView(x, false)}
                  {repliesTo(x.id).map((r) => postView(r, true))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
