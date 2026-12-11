"use client";

import { announceProgress } from "@/components/player/scorm-bridge";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  completeLesson,
  getDiscussion,
  getPollResults,
  postToDiscussion,
  retakeLesson,
  startLesson,
  submitAnswer,
} from "@/app/l/[slug]/actions";
import {
  type CardApi,
  Discussion,
  InteractionCard,
  PollChart,
  Rich,
} from "@/components/player/interaction-card";
import { Button } from "@/components/ui/button";
import { INTERACTION_LABELS } from "@/lib/interactions/schema";
import type { PublicInteraction } from "@/lib/player/public";
import type { ResponseView, SessionState, SubmitResult, Visitor } from "@/lib/player/types";

// Plays the questions of a Trail section with no video: one question at a time, with Back and
// Next, then a review step with the Finish button. Answers are graded on the server by the same
// rules as questions inside a video lesson.

const TOKEN_KEY = "sb_learner_token";

function readToken(): string | null {
  try {
    return window.sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

type Props = {
  /** The share slug of the questions lesson behind this section */
  slug: string;
  visitor: Visitor;
  questionCount: number;
  points: number;
  /** Where "Next section" leads, or null on the last section */
  nextHref: string | null;
  overviewHref: string;
};

/** The ID of the question at this step when it still takes an answer, else null. */
function needsAnswer(session: SessionState, step: number): string | null {
  const item = session.interactions[step];
  if (!item) return null;
  const response = session.responses[item.id];
  return !response || response.canRetry ? item.id : null;
}

const STATE_TEXT: Record<ResponseView["state"], string> = {
  correct: "Correct",
  partial: "Partly correct",
  incorrect: "Not correct",
  pending: "Waiting for your instructor’s grading",
  done: "Done",
};

export function QuizPlayer({ slug, visitor, questionCount, points, nextHref, overviewHref }: Props) {
  const router = useRouter();
  const [session, setSession] = useState<SessionState | null>(
    visitor.kind === "active" ? visitor.session : null,
  );
  const [step, setStep] = useState(() => {
    if (visitor.kind !== "active") return 0;
    // Resume at the first question still waiting for an answer.
    const s = visitor.session;
    const first = s.interactions.findIndex((i) => !s.responses[i.id]);
    return first < 0 ? s.interactions.length : first;
  });
  // The question whose answer form is open. It stays open after a final answer, so the learner
  // reads the feedback before moving on. Coming back later shows the short "answered" view.
  const [liveId, setLiveId] = useState<string | null>(() =>
    visitor.kind === "active" ? needsAnswer(visitor.session, step) : null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const tokenRef = useRef<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    tokenRef.current = readToken();
  }, []);

  // Move keyboard focus to the new question after Back, Next or Continue.
  useEffect(() => {
    if (moved.current) headingRef.current?.focus();
  }, [step, session?.attempt.id, session?.attempt.completed]);

  const api: CardApi = useMemo(
    () => ({
      submit: (id, answer) => submitAnswer(slug, id, answer, tokenRef.current),
      pollResults: (id) => getPollResults(slug, id, tokenRef.current),
      discussion: (id) => getDiscussion(slug, id, tokenRef.current),
      post: (id, body, parentId) => postToDiscussion(slug, id, body, parentId, tokenRef.current),
    }),
    [slug],
  );

  const go = (next: number) => {
    moved.current = true;
    setError(null);
    setStep(next);
    setLiveId(session ? needsAnswer(session, next) : null);
  };

  async function start(work: () => Promise<SessionState | null>, message: string) {
    setBusy(true);
    setError(null);
    const next = await work().catch(() => null);
    setBusy(false);
    if (!next) return setError("That did not work. Check your connection and try again.");
    moved.current = true;
    setSession(next);
    setStep(0);
    setLiveId(needsAnswer(next, 0));
    setAnnouncement(message);
    // The section list shows this section as in progress.
    router.refresh();
  }

  function handleResult(interactionId: string, result: Extract<SubmitResult, { ok: true }>) {
    setSession((s) =>
      s
        ? {
            ...s,
            responses: { ...s.responses, [interactionId]: result.response },
            attempt: {
              ...s.attempt,
              score: result.score,
              maxScore: result.maxScore,
              pendingPoints: result.pendingPoints,
            },
          }
        : s,
    );
  }

  async function finish() {
    setBusy(true);
    setError(null);
    const done = await completeLesson(slug, tokenRef.current).catch(() => null);
    setBusy(false);
    if (!done) return setError("The section did not finish saving. Check your connection and try again.");
    moved.current = true;
    setSession(done);
    setAnnouncement("Section complete.");
    announceProgress();
    // The section list and the Trail score come from the server.
    router.refresh();
  }

  const live = (
    <div role="status" aria-live="polite" className="sr-only" data-testid="announcer">
      {announcement}
    </div>
  );
  const alert = error && (
    <p role="alert" className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium">
      {error}
    </p>
  );

  if (!session) {
    return (
      <section
        aria-labelledby="quiz-start"
        className="flex max-w-2xl flex-col gap-3 rounded-lg border bg-card p-4"
      >
        {live}
        <h3 id="quiz-start" className="text-base font-semibold">
          Ready to start
        </h3>
        <p className="text-sm text-muted-foreground">
          {questionCount} {questionCount === 1 ? "question" : "questions"} · {points}{" "}
          {points === 1 ? "point" : "points"}. Questions show one at a time.
        </p>
        {alert}
        <Button
          type="button"
          className="self-start"
          disabled={busy}
          onClick={() => start(() => startLesson(slug, tokenRef.current), "Section started.")}
        >
          {busy ? "Starting…" : "Start section"}
        </Button>
      </section>
    );
  }

  const items = session.interactions;
  const total = items.length;
  const answered = items.filter((i) => session.responses[i.id]).length;

  if (session.attempt.completed) {
    return (
      <section
        aria-labelledby="quiz-done"
        className="flex max-w-2xl flex-col gap-4 rounded-lg border bg-card p-4"
      >
        {live}
        <h3 id="quiz-done" ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
          Section complete
        </h3>
        {session.attempt.maxScore > 0 && (
          <p className="text-sm">
            Score: {session.attempt.score} of {session.attempt.maxScore} points.
            {session.attempt.pendingPoints > 0 &&
              ` ${session.attempt.pendingPoints} of those points wait on your instructor’s grading.`}
          </p>
        )}
        <ol className="divide-y rounded-lg border text-sm">
          {items.map((item, index) => {
            const r = session.responses[item.id];
            return (
              <li key={item.id} className="flex flex-col gap-1 px-3 py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">
                    Question {index + 1}: {INTERACTION_LABELS[item.type]}
                  </span>
                  <span className="text-muted-foreground">
                    {r ? STATE_TEXT[r.state] : "Not answered"}
                    {r && r.score !== null && item.points > 0 && ` · ${r.score} of ${item.points}`}
                  </span>
                </div>
                {r?.comment && (
                  <p className="whitespace-pre-wrap">
                    <span className="font-medium">Comment from your instructor: </span>
                    {r.comment}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
        {alert}
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={nextHref ?? overviewHref}
            className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {nextHref ? "Next section" : "Back to the Trail overview"}
          </Link>
          {session.canRetake && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() =>
                start(
                  () => retakeLesson(slug, tokenRef.current),
                  "New attempt started. Your earlier score counts until you finish this attempt.",
                )
              }
            >
              Retake section
            </Button>
          )}
        </div>
        {session.canRetake && (
          <p className="text-sm text-muted-foreground">
            A retake starts over. The new score replaces the earlier one when you finish the retake.
          </p>
        )}
      </section>
    );
  }

  const current: PublicInteraction | undefined = items[step];
  const response = current ? session.responses[current.id] : undefined;
  const nav = (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
      <Button type="button" variant="outline" disabled={step === 0} onClick={() => go(step - 1)}>
        Back
      </Button>
      <span className="text-sm text-muted-foreground">
        {answered} of {total} answered
      </span>
      <Button type="button" variant="outline" disabled={step >= total} onClick={() => go(step + 1)}>
        {step === total - 1 ? "Review and finish" : "Next"}
      </Button>
    </div>
  );

  return (
    <div className="flex max-w-2xl flex-col gap-4 rounded-lg border bg-card p-4">
      {live}
      {current ? (
        <>
          <p className="text-sm font-medium text-muted-foreground">
            Question {step + 1} of {total}
          </p>
          {liveId !== current.id && response ? (
            <Answered interaction={current} response={response} api={api} headingRef={headingRef} />
          ) : (
            <InteractionCard
              key={`${current.id}:${session.attempt.id}`}
              interaction={current}
              previous={response}
              api={api}
              onResult={(result) => handleResult(current.id, result)}
              onContinue={() => go(step + 1)}
              headingRef={headingRef}
            />
          )}
        </>
      ) : (
        <section aria-labelledby="quiz-review" className="flex flex-col gap-3">
          <h3
            id="quiz-review"
            ref={headingRef}
            tabIndex={-1}
            className="text-base font-semibold outline-none"
          >
            Review and finish
          </h3>
          <p className="text-sm">
            You answered {answered} of {total} {total === 1 ? "question" : "questions"}.
            {answered < total && " Questions left without an answer earn no points."}
          </p>
          {answered < total && (
            <ul className="flex flex-wrap gap-2">
              {items.map((item, index) =>
                session.responses[item.id] ? null : (
                  <li key={item.id}>
                    <Button type="button" variant="outline" size="sm" onClick={() => go(index)}>
                      Go to question {index + 1}
                    </Button>
                  </li>
                ),
              )}
            </ul>
          )}
          {alert}
          <Button type="button" className="self-start" disabled={busy} onClick={finish}>
            {busy ? "Saving…" : answered < total ? "Finish section anyway" : "Finish section"}
          </Button>
        </section>
      )}
      {nav}
    </div>
  );
}

/** A question the learner already answered and may not try again. */
function Answered({
  interaction,
  response,
  api,
  headingRef,
}: {
  interaction: PublicInteraction;
  response: ResponseView;
  api: CardApi;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const body = interaction.body;
  const mine = (response.answer as { choiceId?: string } | null)?.choiceId ?? "";
  return (
    <section className="flex flex-col gap-4" aria-labelledby={`answered-${interaction.id}`}>
      <h3
        id={`answered-${interaction.id}`}
        ref={headingRef}
        tabIndex={-1}
        className="text-base font-semibold outline-none focus-visible:underline"
      >
        {INTERACTION_LABELS[interaction.type]}
      </h3>
      <Rich html={interaction.promptHtml} className="text-[0.95rem] leading-relaxed" />
      <p className="rounded-lg border bg-muted px-3 py-2 text-sm">
        <span className="font-semibold">You answered this question. </span>
        {STATE_TEXT[response.state]}
        {response.score !== null &&
          interaction.points > 0 &&
          ` · ${response.score} of ${interaction.points} points`}
        .
      </p>
      {body.type === "POLL" && body.showResults && (
        <PollChart interactionId={interaction.id} choices={body.choices} mine={mine} api={api} />
      )}
      {body.type === "DISCUSSION" && <Discussion interactionId={interaction.id} api={api} />}
    </section>
  );
}
