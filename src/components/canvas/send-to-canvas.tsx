"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import {
  canvasCourses,
  canvasModules,
  forgetCanvasSend,
  sendCanvasGrades,
  sendToCanvas,
} from "@/app/dashboard/canvas-actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { CanvasCourse, CanvasModule, CanvasSend } from "@/lib/canvas/canvas";

/** What a page loads for the Canvas pieces. points is the activity's points possible. */
export type CanvasInfo = { connected: boolean; sends: CanvasSend[]; points: number };

const selectClass =
  "h-9 rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const alertClass = "rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium";
const linkClass = "font-medium text-primary underline underline-offset-4";
// A fixed time zone keeps the server and the browser on the same text.
const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" });

type Props = {
  kind: "lesson" | "trail";
  targetId: string;
  published: boolean;
  canvas: CanvasInfo;
};

/** The "Send to Canvas" section of a lesson or Trail: the form, then the earlier sends. */
export function SendToCanvas({ kind, targetId, published, canvas }: Props) {
  const points = canvas.points;
  const id = useId();
  const router = useRouter();
  const what = kind === "lesson" ? "lesson" : "Trail";
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [courses, setCourses] = useState<CanvasCourse[] | null>(null);
  const [modules, setModules] = useState<CanvasModule[]>([]);
  const [courseId, setCourseId] = useState("");
  const [moduleId, setModuleId] = useState("");
  const [graded, setGraded] = useState<"" | "yes" | "no">("");
  const [publish, setPublish] = useState(false);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const courseRef = useRef<HTMLSelectElement>(null);
  const wantedCourse = useRef("");
  // Opening the form moves focus into the form. Closing the form returns focus to the heading.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) courseRef.current?.focus();
    if (!open && wasOpen.current) headingRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const openForm = () => {
    setOpen(true);
    setError(null);
    setNotice(null);
    if (courses) return;
    startTransition(async () => {
      const result = await canvasCourses().catch(() => null);
      if (!result?.ok) {
        // Close the form so the button offers a fresh try.
        setOpen(false);
        return setError(result?.error ?? "Something went wrong. Try again.");
      }
      setCourses(result.courses);
    });
  };

  const pickCourse = (value: string) => {
    setCourseId(value);
    setModuleId("");
    setModules([]);
    wantedCourse.current = value;
    if (!value) return;
    startTransition(async () => {
      const result = await canvasModules(value).catch(() => null);
      // A slow answer for a course the instructor already left is dropped.
      if (wantedCourse.current !== value) return;
      if (!result?.ok) return setError(result?.error ?? "Something went wrong. Try again.");
      setError(null);
      setModules(result.modules);
    });
  };

  const send = () => {
    if (!courseId) return setError("Choose a course.");
    if (!graded) return setError("Choose graded or ungraded.");
    setError(null);
    startTransition(async () => {
      const result = await sendToCanvas({
        kind,
        targetId,
        courseId,
        moduleId,
        graded: graded === "yes",
        publish,
      }).catch(() => null);
      if (!result) return setError("Something went wrong. Try again.");
      if (!result.ok) return setError(result.error);
      setOpen(false);
      setGraded("");
      setNotice(
        result.warning ??
          `Sent to ${result.send.courseName}. ${publish ? "The new items are published." : "The new items are unpublished drafts in Canvas. Publish them in Canvas when you are ready."}`,
      );
      router.refresh();
    });
  };

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <h2
        id={`${id}-title`}
        ref={headingRef}
        tabIndex={-1}
        className="rounded-sm text-lg font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        Send to Canvas
      </h2>
      <p
        role="status"
        aria-live="polite"
        data-testid="canvas-notice"
        className={notice ? "rounded-md border bg-card px-3 py-2 text-sm" : "sr-only"}
      >
        {notice}
      </p>

      {!canvas.connected ? (
        <p className="text-sm">
          Switchback places this {what} in a Canvas course for you, with a gradebook column when you want one.{" "}
          <Link href="/dashboard/canvas" className={linkClass}>
            Connect your Canvas account
          </Link>{" "}
          to start.
        </p>
      ) : !published ? (
        <p className="text-sm">
          Publish the {what} first. Then send the {what} to a Canvas course.
        </p>
      ) : !open ? (
        <>
          <p className="text-sm text-muted-foreground">
            Creates a Canvas page with this {what} embedded. Each time, you choose the course and graded or
            ungraded.
          </p>
          <Button type="button" className="self-start" onClick={openForm}>
            Send to Canvas
          </Button>
        </>
      ) : (
        <form
          className="flex flex-col gap-4 rounded-lg border bg-card p-4"
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-course`}>Canvas course</Label>
            <select
              id={`${id}-course`}
              ref={courseRef}
              className={selectClass}
              value={courseId}
              disabled={!courses}
              onChange={(event) => pickCourse(event.target.value)}
            >
              <option value="">{courses ? "Choose a course" : "Loading your courses…"}</option>
              {courses?.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.name}
                  {course.code && course.code !== course.name ? ` (${course.code})` : ""}
                </option>
              ))}
            </select>
            {courses?.length === 0 && (
              <p className="text-sm text-muted-foreground">Canvas lists no course with you as a teacher.</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-module`}>Module (optional)</Label>
            <select
              id={`${id}-module`}
              className={selectClass}
              value={moduleId}
              disabled={!courseId}
              onChange={(event) => setModuleId(event.target.value)}
            >
              <option value="">No module</option>
              {modules.map((module) => (
                <option key={module.id} value={module.id}>
                  {module.name}
                </option>
              ))}
            </select>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Graded or ungraded?</legend>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-graded`}
                className="mt-1"
                checked={graded === "yes"}
                disabled={points <= 0}
                onChange={() => setGraded("yes")}
              />
              <span>
                <span className="font-medium">Graded.</span> A page plus a gradebook column worth {points}{" "}
                {points === 1 ? "point" : "points"}. Scores reach the column when you choose Send grades.
                {points <= 0 && ` This ${what} has no points.`}
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-graded`}
                className="mt-1"
                checked={graded === "no"}
                onChange={() => setGraded("no")}
              />
              <span>
                <span className="font-medium">Ungraded.</span> A page only. Nothing is added to the Canvas
                gradebook.
              </span>
            </label>
          </fieldset>

          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={publish}
              onChange={(event) => setPublish(event.target.checked)}
            />
            <span>Publish in Canvas right away. Leave this off to review the new items in Canvas first.</span>
          </label>

          {error && (
            <p role="alert" className={alertClass}>
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Working…" : "Send"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => {
                setError(null);
                setOpen(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
      {!open && error && (
        <p role="alert" className={alertClass}>
          {error}
        </p>
      )}

      <CanvasSends sends={canvas.sends} connected={canvas.connected} />
    </section>
  );
}

/** Earlier sends with their Canvas links, the grade push and a way to drop the record. */
export function CanvasSends({
  sends,
  connected,
  gradedOnly = false,
  level = "h3",
}: {
  sends: CanvasSend[];
  connected: boolean;
  /** Show only sends with a gradebook column (the grades screens) */
  gradedOnly?: boolean;
  level?: "h2" | "h3";
}) {
  const Heading = level;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<{
    id: string;
    sent: number;
    waiting: number;
    unmatched: { name: string; email: string | null }[];
    review: { name: string; email: string | null }[];
    confirmed: boolean;
  } | null>(null);
  const shown = gradedOnly ? sends.filter((send) => send.assignmentId) : sends;
  if (shown.length === 0) return null;

  const grades = (send: CanvasSend) => {
    setBusyId(send.id);
    setError(null);
    setReport(null);
    startTransition(async () => {
      const result = await sendCanvasGrades(send.id).catch(() => null);
      setBusyId(null);
      if (!result) return setError("Something went wrong. Try again.");
      if (!result.ok) return setError(result.error);
      setReport({
        id: send.id,
        sent: result.sent,
        waiting: result.waiting,
        unmatched: result.unmatched,
        review: result.review,
        confirmed: result.confirmed,
      });
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <Heading className="text-sm font-semibold">{gradedOnly ? "Canvas gradebook" : "In Canvas"}</Heading>
      {error && (
        <p role="alert" className={alertClass}>
          {error}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {shown.map((send) => (
          <li
            key={send.id}
            data-testid="canvas-send"
            className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-sm"
          >
            <p>
              <span className="font-medium">{send.courseName}</span>
              {send.moduleName && `, module ${send.moduleName}`} · {send.assignmentId ? "Graded" : "Ungraded"}{" "}
              · sent {day(send.createdAt)}
              {send.status === "partial" && " · Canvas did not finish every step"}
            </p>
            <p className="flex flex-wrap gap-x-4 gap-y-1">
              {send.pageUrl && (
                <a href={send.pageUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
                  Open the Canvas page<span className="sr-only"> in {send.courseName} (new tab)</span>
                </a>
              )}
              {send.assignmentUrl && (
                <a href={send.assignmentUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
                  Open the gradebook column<span className="sr-only"> in {send.courseName} (new tab)</span>
                </a>
              )}
            </p>
            {send.assignmentId && (
              <p className="text-muted-foreground">
                {send.gradesSentAt
                  ? `Grades last sent ${day(send.gradesSentAt)}: ${send.gradesSentCount} ${send.gradesSentCount === 1 ? "score" : "scores"}.`
                  : "No grades sent yet."}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {send.assignmentId && connected && (
                <Button type="button" size="sm" disabled={pending} onClick={() => grades(send)}>
                  {busyId === send.id ? "Sending grades…" : "Send grades to Canvas"}
                  <span className="sr-only"> for {send.courseName}</span>
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  if (
                    !window.confirm(
                      "Remove this record from Switchback? Nothing changes in Canvas. The page and gradebook column stay until you delete them in Canvas.",
                    )
                  )
                    return;
                  startTransition(async () => {
                    const result = await forgetCanvasSend(send.id).catch(() => null);
                    if (!result?.ok) return setError("Something went wrong. Try again.");
                    router.refresh();
                  });
                }}
              >
                Remove record<span className="sr-only"> for {send.courseName}</span>
              </Button>
            </div>
            {report?.id === send.id && (
              <div
                role="status"
                data-testid="canvas-grades-report"
                className="rounded-md border bg-background px-3 py-2"
              >
                <p>
                  {report.confirmed
                    ? `Canvas recorded ${report.sent} ${report.sent === 1 ? "score" : "scores"}.`
                    : `Canvas accepted ${report.sent} ${report.sent === 1 ? "score" : "scores"} and is still recording them. Check the Canvas gradebook in a minute.`}
                  {report.waiting > 0 &&
                    ` ${report.waiting} ${report.waiting === 1 ? "learner is" : "learners are"} unfinished or waiting on a grade. Nothing was sent for them.`}
                </p>
                {report.review.length > 0 && (
                  <>
                    <p className="mt-2 font-medium">
                      More than one sign-in used these emails. Learners type their own email, so check whose
                      work this is, then enter these scores in Canvas by hand:
                    </p>
                    <ul className="list-disc pl-5">
                      {report.review.map((learner, index) => (
                        <li key={index}>
                          {learner.name}
                          {learner.email ? ` (${learner.email})` : ""}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {report.unmatched.length > 0 && (
                  <>
                    <p className="mt-2 font-medium">
                      No Canvas student in this course matches these emails. Enter these scores in Canvas by
                      hand:
                    </p>
                    <ul className="list-disc pl-5">
                      {report.unmatched.map((learner, index) => (
                        <li key={index}>
                          {learner.name}
                          {learner.email ? ` (${learner.email})` : " (no email)"}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
