import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { currentInstructor } from "@/auth";
import { InstructorHeader } from "@/components/site-header";
import { percentText } from "@/lib/gradebook/summary";
import { LEG_LABELS } from "@/lib/trail/schema";
import { CanvasSends } from "@/components/canvas/send-to-canvas";
import { LtiSync } from "@/components/lti/lti-sync";
import { getCanvasStatus, listSends } from "@/server/canvas";
import { ltiGrades } from "@/server/lti";
import { getTrailGrades } from "@/server/trails";

export const metadata: Metadata = { title: "Trail grades" };
// Send to Canvas and Send grades make several Canvas calls in one request.
export const maxDuration = 60;

const buttonLink = "rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted";

async function Grades({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const instructor = await currentInstructor();
  if (!instructor) redirect("/signin");
  const grades = await getTrailGrades(instructor, id);
  if (!grades) notFound();
  const [status, sends, lti] = await Promise.all([
    getCanvasStatus(instructor),
    listSends(instructor, "trail", id),
    ltiGrades(instructor, { kind: "trail", id }),
  ]);
  const legs = grades.legs.filter((leg) => leg.available);
  const exportBase = `/dashboard/trails/${grades.trailId}/grades/export`;
  const waiting = grades.rows.reduce((sum, row) => sum + row.ungraded, 0);

  return (
    <main id="main" className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-4 py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Link href={`/dashboard/trails/${grades.trailId}`} className="text-sm underline underline-offset-4">
            Back to the Trail editor
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Grades: {grades.title}</h1>
          <p className="text-sm text-muted-foreground">
            {grades.rows.length} {grades.rows.length === 1 ? "learner" : "learners"} · {grades.maxScore}{" "}
            points possible
            {waiting > 0 && ` · ${waiting} ${waiting === 1 ? "answer waits" : "answers wait"} for grading`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`${exportBase}?format=learners`} className={buttonLink}>
            Download scores (CSV)
          </a>
          <a href={`${exportBase}?format=canvas`} className={buttonLink}>
            Download Canvas import file
          </a>
        </div>
      </div>

      <p className="max-w-3xl text-sm text-muted-foreground">
        The Trail score adds up the points in every section that counts. Each section uses the learner’s
        newest finished attempt. Open a section’s grades to read answers, grade free responses and leave
        comments. The Canvas file leaves a score empty until the learner finishes every section and nothing
        waits for grading.
      </p>

      {grades.rows.length === 0 ? (
        <p className="rounded-lg border border-dashed px-3 py-6 text-sm text-muted-foreground">
          No learners have started this Trail yet.
        </p>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label="Trail scores"
          className="overflow-x-auto rounded-lg border"
        >
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">
              One row per learner. One column per section, then the combined Trail score.
            </caption>
            <thead className="bg-muted text-left">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Learner
                </th>
                {legs.map((leg, index) => (
                  <th key={leg.id} scope="col" className="min-w-32 px-3 py-2 align-bottom font-semibold">
                    <span className="block">
                      {index + 1}. {leg.title}
                    </span>
                    <span className="block font-normal text-muted-foreground">
                      {LEG_LABELS[leg.type]}
                      {leg.maxScore > 0 && ` · ${leg.maxScore} ${leg.maxScore === 1 ? "pt" : "pts"}`}
                      {!leg.counts && leg.maxScore > 0 && " · practice"}
                    </span>
                    {leg.lessonId && (
                      <Link
                        href={`/dashboard/lessons/${leg.lessonId}/grades`}
                        className="font-normal text-primary underline underline-offset-4"
                        aria-label={`Open grades for section ${index + 1}, ${leg.title}`}
                      >
                        Open grades
                      </Link>
                    )}
                  </th>
                ))}
                <th scope="col" className="px-3 py-2 align-bottom font-semibold">
                  Trail score
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {grades.rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    <span className="block">{row.name}</span>
                    {row.email && (
                      <span className="block font-normal text-muted-foreground">{row.email}</span>
                    )}
                  </th>
                  {legs.map((leg) => {
                    const work = row.legs[leg.id];
                    return (
                      <td key={leg.id} className="px-3 py-2">
                        {!work?.started ? (
                          <span className="text-muted-foreground">Not started</span>
                        ) : (
                          <>
                            {leg.maxScore > 0 && (
                              <span className="block tabular-nums">
                                {work.score} of {leg.maxScore}
                              </span>
                            )}
                            <span className="block text-muted-foreground">
                              {work.done ? "Done" : "In progress"}
                              {work.ungraded > 0 && ` · ${work.ungraded} to grade`}
                            </span>
                          </>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-3 py-2">
                    <span className="block font-medium tabular-nums">
                      {row.score} of {row.maxScore} ({percentText(row.score, row.maxScore)})
                    </span>
                    <span className="block text-muted-foreground">
                      {row.complete
                        ? row.ungraded > 0
                          ? "Finished, waiting for grading"
                          : "Finished"
                        : `${row.doneCount} of ${legs.length} sections done`}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {lti && <LtiSync target={`trail:${id}`} info={lti} />}
      <CanvasSends sends={sends} connected={status !== null} gradedOnly level="h2" />
    </main>
  );
}

export default function TrailGradesPage({ params }: PageProps<"/dashboard/trails/[id]/grades">) {
  return (
    <>
      <InstructorHeader />
      <Suspense
        fallback={
          <main id="main" className="p-8 text-muted-foreground">
            <p role="status">Loading grades…</p>
          </main>
        }
      >
        <Grades params={params} />
      </Suspense>
    </>
  );
}
