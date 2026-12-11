"use client";

import Link from "next/link";
import { useId, useRef, useState, useTransition } from "react";
import { gradeAllUngraded, gradeResponse } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SCORED } from "@/lib/editor/defaults";
import { countedAttempt, needsGrading, percentText, responseScore } from "@/lib/gradebook/summary";
import type { GbInteraction, GbLearner, GbResponse, Gradebook, GradebookResult } from "@/lib/gradebook/types";
import { INTERACTION_LABELS } from "@/lib/interactions/schema";
import { formatTimestamp } from "@/lib/time";

const SECTIONS = [
  { key: "learners", label: "Learners" },
  { key: "queue", label: "Needs grading" },
  { key: "questions", label: "Questions" },
] as const;
type Section = (typeof SECTIONS)[number]["key"];

const fieldClass =
  "rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const th = "px-3 py-2 text-left font-medium";
const td = "px-3 py-2 align-top";

type Grade = (
  work: () => Promise<GradebookResult>,
  done: string,
  onFail?: (message: string) => void,
  after?: (book: Gradebook) => void,
) => void;

const minutes = (seconds: number) => {
  const m = Math.round(seconds / 60);
  return m < 1 ? "under 1 min" : `${m} min`;
};

function LocalTime({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
    </time>
  );
}

export function GradebookView({ initial }: { initial: Gradebook }) {
  const [book, setBook] = useState(initial);
  const [section, setSection] = useState<Section>("learners");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const detailRef = useRef<HTMLHeadingElement>(null);

  const grade: Grade = (work, done, onFail = setError, after) => {
    setError(null);
    startTransition(async () => {
      const result = await work().catch((): GradebookResult => ({
        ok: false,
        error: "Something went wrong. Try again.",
      }));
      if (!result.ok) return onFail(result.error);
      setBook(result.gradebook);
      setNotice((old) => (old === done ? `${done} ` : done));
      after?.(result.gradebook);
    });
  };

  const counted = book.learners.map((learner) => ({ learner, attempt: countedAttempt(learner) }));
  const finished = counted.filter((c) => c.attempt.completed);
  const average =
    finished.length && book.maxScore > 0
      ? Math.round(
          (finished.reduce((sum, c) => sum + c.attempt.score, 0) / (finished.length * book.maxScore)) * 100,
        )
      : null;
  const ungradedTotal = counted.reduce((sum, c) => sum + c.attempt.ungraded, 0);
  const open = book.learners.find((l) => l.key === openKey) ?? null;
  const exportBase = `/dashboard/lessons/${book.lessonId}/grades/export`;

  return (
    <div className="flex flex-col gap-6">
      <div role="status" aria-live="polite" className="sr-only" data-testid="grade-notice">
        {notice}
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Link
            href={book.trail ? `/dashboard/trails/${book.trail.id}/grades` : "/dashboard"}
            className="text-sm underline underline-offset-4"
          >
            {book.trail ? `Back to grades for the Trail “${book.trail.title}”` : "Back to your lessons"}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Grades: {book.title}</h1>
          <p className="text-sm text-muted-foreground">
            {book.learners.length} {book.learners.length === 1 ? "learner" : "learners"} · {finished.length}{" "}
            completed · average {average === null ? "–" : `${average}%`} · {book.maxScore}{" "}
            {book.maxScore === 1 ? "point" : "points"} possible
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/dashboard/lessons/${book.lessonId}`}
            className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted"
          >
            {book.trail ? "Edit questions" : "Edit lesson"}
          </Link>
          {/* Plain links: these are file downloads, not pages. */}
          <a
            href={`${exportBase}?format=attempts`}
            download
            className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted"
          >
            Download all attempts (CSV)
          </a>
          <a
            href={`${exportBase}?format=canvas`}
            download
            className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted"
          >
            Download for Canvas import (CSV)
          </a>
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        The grade of record is the newest completed attempt. The Canvas file leaves the score empty for a
        learner who has not finished or still waits on a grade, so an import never lowers a Canvas grade.
        Canvas matches rows by SIS Login ID, filled here with the learner’s email.
      </p>

      <nav aria-label="Gradebook sections" className="flex gap-1 border-b">
        {SECTIONS.map((s) => (
          <button
            key={s.key}
            type="button"
            aria-current={section === s.key ? "true" : undefined}
            onClick={() => setSection(s.key)}
            className={`-mb-px rounded-t-md border-b-2 px-4 py-2 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${
              section === s.key
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {s.label}
            {s.key === "queue" && ungradedTotal > 0 ? ` (${ungradedTotal})` : ""}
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

      {book.learners.length === 0 && (
        <p className="rounded-lg border border-dashed px-3 py-6 text-sm text-muted-foreground">
          No learner has started this lesson yet. Publish the lesson and share the link. Your own previews
          never show here.
        </p>
      )}

      {section === "learners" && book.learners.length > 0 && (
        <>
          <div
            tabIndex={0}
            role="region"
            aria-label="Learner scores"
            className="overflow-x-auto rounded-lg border bg-card"
          >
            <table className="w-full min-w-[720px] text-sm">
              <caption className="sr-only">
                One row per learner. The score comes from the newest completed attempt.
              </caption>
              <thead className="border-b bg-muted/50">
                <tr>
                  <th scope="col" className={th}>
                    Learner
                  </th>
                  <th scope="col" className={th}>
                    Status
                  </th>
                  <th scope="col" className={th}>
                    Score
                  </th>
                  <th scope="col" className={th}>
                    Percent
                  </th>
                  <th scope="col" className={th}>
                    Attempts
                  </th>
                  <th scope="col" className={th}>
                    Time
                  </th>
                  <th scope="col" className={th}>
                    To grade
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {counted.map(({ learner, attempt }) => (
                  <tr key={learner.key} className={learner.key === openKey ? "bg-primary/10" : undefined}>
                    <th scope="row" className={`${td} text-left font-normal`}>
                      <button
                        type="button"
                        aria-expanded={learner.key === openKey}
                        className="rounded-sm text-left font-medium text-primary underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                        onClick={() => {
                          setOpenKey(learner.key === openKey ? null : learner.key);
                          if (learner.key !== openKey) window.setTimeout(() => detailRef.current?.focus(), 0);
                        }}
                      >
                        {learner.name}
                      </button>
                      <div className="text-muted-foreground">{learner.email ?? "No email"}</div>
                      {learner.signIns > 1 && (
                        <div className="text-muted-foreground">
                          This email signed in from {learner.signIns} browsers
                        </div>
                      )}
                    </th>
                    <td className={td}>{attempt.completed ? "Completed" : "In progress"}</td>
                    <td className={`${td} tabular-nums`}>
                      {attempt.score} / {attempt.maxScore}
                    </td>
                    <td className={`${td} tabular-nums`}>{percentText(attempt.score, attempt.maxScore)}</td>
                    <td className={`${td} tabular-nums`}>{learner.attempts.length}</td>
                    <td className={td}>{minutes(attempt.timeSpentSec)}</td>
                    <td className={`${td} tabular-nums`}>{attempt.ungraded || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {open && (
            <LearnerDetail
              key={open.key}
              learner={open}
              interactions={book.interactions}
              lessonId={book.lessonId}
              notesMaxScore={book.notesMaxScore}
              pending={pending}
              grade={grade}
              headingRef={detailRef}
            />
          )}
        </>
      )}

      {section === "queue" && book.learners.length > 0 && (
        <Queue book={book} pending={pending} grade={grade} />
      )}

      {section === "questions" && book.learners.length > 0 && <Questions book={book} />}
    </div>
  );
}

function LearnerDetail({
  learner,
  interactions,
  lessonId,
  notesMaxScore,
  pending,
  grade,
  headingRef,
}: {
  learner: GbLearner;
  interactions: GbInteraction[];
  lessonId: string;
  notesMaxScore: number;
  pending: boolean;
  grade: Grade;
  headingRef: React.Ref<HTMLHeadingElement>;
}) {
  const id = useId();
  const [attemptId, setAttemptId] = useState(countedAttempt(learner).id);
  const attempt = learner.attempts.find((a) => a.id === attemptId) ?? countedAttempt(learner);
  const isCounted = attempt === countedAttempt(learner);

  return (
    <section aria-labelledby={`${id}-h`} className="flex flex-col gap-4 rounded-lg border bg-card p-4">
      <h2 id={`${id}-h`} ref={headingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
        Answers from {learner.name}
      </h2>
      {learner.attempts.length > 1 && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-attempt`}>Attempt</Label>
          <select
            id={`${id}-attempt`}
            className={`${fieldClass} h-8 self-start py-0`}
            value={attempt.id}
            onChange={(event) => setAttemptId(event.target.value)}
          >
            {learner.attempts.map((a) => (
              <option key={a.id} value={a.id}>
                Attempt {a.order}: {a.score} / {a.maxScore}
                {a === countedAttempt(learner) ? " (counts for the grade)" : ""}
                {a.completed ? "" : " (in progress)"}
              </option>
            ))}
          </select>
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        Started <LocalTime iso={attempt.startedAt} />.{" "}
        {attempt.completedAt ? (
          <>
            Completed <LocalTime iso={attempt.completedAt} />.
          </>
        ) : (
          "Not completed yet."
        )}{" "}
        {minutes(attempt.timeSpentSec)} in the lesson. Score {attempt.score} / {attempt.maxScore}.
        {notesMaxScore > 0 &&
          ` Class notes: ${attempt.notesScore} / ${notesMaxScore} of those points.`}
        {!isCounted && " This attempt does not count. The newest completed attempt sets the grade."}
      </p>
      <ol className="flex flex-col gap-3">
        {interactions.map((interaction, index) => {
          const response = attempt.responses.find((r) => r.interactionId === interaction.id);
          return (
            <li key={interaction.id} className="flex flex-col gap-2 rounded-lg border p-3">
              <QuestionHead interaction={interaction} number={index + 1} />
              {response ? (
                <ResponseBlock
                  key={response.id}
                  number={index + 1}
                  interaction={interaction}
                  response={response}
                  who={learner.name}
                  lessonId={lessonId}
                  pending={pending}
                  grade={grade}
                />
              ) : (
                <p className="text-sm text-muted-foreground">No answer.</p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function QuestionHead({ interaction, number }: { interaction: GbInteraction; number: number }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm font-medium">
        Question {number} · {INTERACTION_LABELS[interaction.type]} · {formatTimestamp(interaction.timeSec)}
        {interaction.points > 0
          ? ` · ${interaction.points} ${interaction.points === 1 ? "point" : "points"}`
          : " · no points"}
      </p>
      <div
        className="rich text-sm text-muted-foreground"
        dangerouslySetInnerHTML={{ __html: interaction.promptHtml }}
      />
    </div>
  );
}

/** One answer with its score. Scored types get a score box and a comment box. */
function ResponseBlock({
  number,
  interaction,
  response,
  who,
  lessonId,
  pending,
  grade,
  onGraded,
}: {
  number: number;
  /** Runs after a saved grade, for lists where the graded answer leaves the screen */
  onGraded?: () => void;
  interaction: GbInteraction;
  response: GbResponse;
  who: string;
  lessonId: string;
  pending: boolean;
  grade: Grade;
}) {
  const id = useId();
  const scored = SCORED.includes(interaction.type) && interaction.points > 0;
  const current = responseScore(response);
  const [score, setScore] = useState(current === null ? "" : String(current));
  const [comment, setComment] = useState(response.comment);
  const [problem, setProblem] = useState<string | null>(null);
  const waiting = needsGrading(interaction, response);
  const overridden = interaction.type !== "FREE_RESPONSE" && response.manualScore !== null;

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm whitespace-pre-wrap">
        <span className="font-medium">Answer: </span>
        {response.answerText || "(empty)"}
      </p>
      {interaction.type !== "FREE_RESPONSE" && scored && (
        <p className="text-sm text-muted-foreground">
          {response.tries} {response.tries === 1 ? "try" : "tries"}. Automatic score {response.autoScore ?? 0}{" "}
          / {interaction.points}.{overridden && ` You changed the score to ${response.manualScore}.`}
        </p>
      )}
      {scored && (
        <form
          className="flex flex-wrap items-end gap-3"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setProblem(null);
            const value = score.trim() === "" ? null : Number(score);
            if (value !== null && (!Number.isFinite(value) || value < 0 || value > interaction.points)) {
              return setProblem(`Enter a score from 0 to ${interaction.points}.`);
            }
            if (value === null && interaction.type === "FREE_RESPONSE" && !comment.trim()) {
              return setProblem(`Enter a score from 0 to ${interaction.points}.`);
            }
            grade(
              () => gradeResponse(lessonId, response.id, { score: value, comment }),
              `Saved the grade for ${who}.`,
              setProblem,
              (book) => {
                // Show what is stored now (clearing an override brings back the automatic score).
                const saved = book.learners
                  .flatMap((l) => l.attempts)
                  .flatMap((a) => a.responses)
                  .find((r) => r.id === response.id);
                if (saved) {
                  const now = responseScore(saved);
                  setScore(now === null ? "" : String(now));
                  setComment(saved.comment);
                }
                onGraded?.();
              },
            );
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-score`}>
              Score for {who}, question {number} (0 to {interaction.points})
            </Label>
            <Input
              id={`${id}-score`}
              type="number"
              min={0}
              max={interaction.points}
              step="any"
              className="w-24"
              value={score}
              aria-invalid={Boolean(problem)}
              aria-describedby={problem ? `${id}-problem` : undefined}
              onChange={(event) => setScore(event.target.value)}
            />
          </div>
          <div className="flex min-w-56 flex-1 flex-col gap-1.5">
            <Label htmlFor={`${id}-comment`}>
              Comment for {who}, question {number} (optional)
            </Label>
            <textarea
              id={`${id}-comment`}
              rows={1}
              maxLength={5000}
              className={fieldClass}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
            />
          </div>
          <Button type="submit" variant={waiting ? "default" : "outline"} disabled={pending}>
            {waiting ? "Save grade" : "Update grade"}
          </Button>
          {problem && (
            <p id={`${id}-problem`} role="alert" className="w-full text-sm font-medium">
              {problem}
            </p>
          )}
        </form>
      )}
      {scored && waiting && <p className="text-sm font-medium">Waiting for your grade.</p>}
      {scored && interaction.type !== "FREE_RESPONSE" && (
        <p className="text-sm text-muted-foreground">
          Clear the score box and update to return to the automatic score.
        </p>
      )}
    </div>
  );
}

function Queue({ book, pending, grade }: { book: Gradebook; pending: boolean; grade: Grade }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const groups = book.interactions
    .map((interaction, index) => ({
      interaction,
      number: index + 1,
      items: book.learners.flatMap((learner) => {
        const attempt = countedAttempt(learner);
        return attempt.responses
          .filter((r) => r.interactionId === interaction.id && needsGrading(interaction, r))
          .map((response) => ({ learner, response }));
      }),
    }))
    .filter((group) => group.items.length > 0);

  if (groups.length === 0) {
    return (
      <p
        ref={(node) => {
          // The last answer was graded while focus sat inside the list. Keep focus on the page.
          if (node && document.activeElement === document.body) node.focus();
        }}
        tabIndex={-1}
        className="rounded-lg border border-dashed px-3 py-6 text-sm text-muted-foreground outline-none"
      >
        Nothing is waiting for a grade. Free Response answers land here as learners submit them.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
        Answers waiting for a grade
      </h2>
      {groups.map(({ interaction, number, items }) => (
        <section key={interaction.id} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
          <QuestionHead interaction={interaction} number={number} />
          <GradeAll
            interaction={interaction}
            count={items.length}
            book={book}
            pending={pending}
            grade={grade}
          />
          <ul className="flex flex-col gap-3">
            {items.map(({ learner, response }) => (
              <li key={response.id} className="flex flex-col gap-2 rounded-lg border p-3">
                <p className="text-sm font-medium">{learner.name}</p>
                <ResponseBlock
                  number={number}
                  onGraded={() => headingRef.current?.focus()}
                  interaction={interaction}
                  response={response}
                  who={learner.name}
                  lessonId={book.lessonId}
                  pending={pending}
                  grade={grade}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function GradeAll({
  interaction,
  count,
  book,
  pending,
  grade,
}: {
  interaction: GbInteraction;
  count: number;
  book: Gradebook;
  pending: boolean;
  grade: Grade;
}) {
  const id = useId();
  const [score, setScore] = useState(String(interaction.points));
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      className="flex flex-wrap items-end gap-3 rounded-lg bg-muted/50 p-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setProblem(null);
        const value = Number(score);
        if (score.trim() === "" || !Number.isFinite(value) || value < 0 || value > interaction.points) {
          return setProblem(`Enter a score from 0 to ${interaction.points}.`);
        }
        const message = `Give ${value} of ${interaction.points} points to every ungraded answer to this question?`;
        if (!window.confirm(message)) return;
        grade(
          () => gradeAllUngraded(book.lessonId, interaction.id, value),
          "Graded every ungraded answer to the question.",
          setProblem,
        );
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-all`}>Score for all ungraded answers (0 to {interaction.points})</Label>
        <Input
          id={`${id}-all`}
          type="number"
          min={0}
          max={interaction.points}
          step="any"
          className="w-24"
          value={score}
          aria-invalid={Boolean(problem)}
          aria-describedby={problem ? `${id}-problem` : undefined}
          onChange={(event) => setScore(event.target.value)}
        />
      </div>
      <Button type="submit" variant="outline" disabled={pending}>
        Grade all ungraded
      </Button>
      <p className="w-full text-sm text-muted-foreground">
        Covers every attempt, {count} in this list. Change single scores afterward under Learners.
      </p>
      {problem && (
        <p id={`${id}-problem`} role="alert" className="w-full text-sm font-medium">
          {problem}
        </p>
      )}
    </form>
  );
}

function Questions({ book }: { book: Gradebook }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Numbers come from each learner’s counted attempt. The average covers scored answers only.
      </p>
      <ol className="flex flex-col gap-3">
        {book.interactions.map((interaction, index) => {
          const stat = book.stats.find((s) => s.interactionId === interaction.id);
          if (!stat) return null;
          return (
            <li key={interaction.id} className="flex flex-col gap-2 rounded-lg border bg-card p-4">
              <QuestionHead interaction={interaction} number={index + 1} />
              <p className="text-sm">
                {stat.answered} of {book.learners.length} answered.
                {interaction.points > 0 &&
                  (stat.average === null
                    ? " No scores yet."
                    : ` Average ${Math.round(stat.average * 100)}%. ${stat.fullCredit} earned full credit.`)}
              </p>
              {stat.choices.length > 0 && (
                <table className="w-full max-w-xl text-sm">
                  <caption className="sr-only">How many learners picked each choice</caption>
                  <thead>
                    <tr className="border-b">
                      <th scope="col" className="py-1 pr-3 text-left font-medium">
                        Choice
                      </th>
                      <th scope="col" className="px-3 py-1 text-right font-medium">
                        Picked
                      </th>
                      <th scope="col" className="py-1 pl-3 text-right font-medium">
                        Share
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {stat.choices.map((choice, i) => (
                      <tr key={i} className="border-b last:border-0">
                        <th scope="row" className="py-1 pr-3 text-left font-normal">
                          {choice.label}
                          {choice.correct === true && (
                            <span className="ml-2 font-medium text-primary">(correct)</span>
                          )}
                        </th>
                        <td className="px-3 py-1 text-right tabular-nums">{choice.count}</td>
                        <td className="py-1 pl-3 text-right tabular-nums">
                          {stat.answered > 0 ? `${Math.round((choice.count / stat.answered) * 100)}%` : "–"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
