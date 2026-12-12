import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import "katex/dist/katex.min.css";
import { Rich } from "@/components/player/interaction-card";
import { LessonPlayer } from "@/components/player/lesson-player";
import { SiteHeader } from "@/components/site-header";
import { LtiHandoff } from "@/components/player/lti-handoff";
import { ScormBridge } from "@/components/player/scorm-bridge";
import { QuizPlayer } from "@/components/trail/quiz-player";
import { MarkRead, NotYou, SectionHeading, TrailJoin } from "@/components/trail/trail-client";
import { Badge } from "@/components/ui/badge";
import { db } from "@/lib/db";
import { renderRichText } from "@/lib/richtext";
import { canOpen, type LegStatus, legStateText } from "@/lib/trail/progress";
import { LEG_LABELS, parseTextContent } from "@/lib/trail/schema";
import { getPlayableLessonById, getVisitor, resolveLearner, toLessonView } from "@/server/play";
import { getPlayableTrail, hasJoined, type PlayableTrail, trailView } from "@/server/trail-play";

// Sending a score to the LMS after an answer runs past the reply.
export const maxDuration = 60;

/** Tab title is the Trail title. Drafts and unknown slugs get a generic title. */
export async function generateMetadata({ params }: PageProps<"/t/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const trail = await db.trail.findUnique({
    where: { shareSlug: slug },
    select: { title: true, status: true },
  });
  return { title: trail && trail.status === "PUBLISHED" ? trail.title : "Trail" };
}

const linkButton =
  "rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50";

type Search = Promise<Record<string, string | string[] | undefined>>;

async function Trail({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Search }) {
  const { slug } = await params;
  const query = await searchParams;
  const trail = await getPlayableTrail(slug);
  if (!trail) notFound();
  const learner = await resolveLearner();
  const joined = learner ? await hasJoined(trail, learner) : false;
  const view = await trailView(trail, joined ? learner : null);
  const { summary } = view;
  const base = `/t/${trail.shareSlug}`;
  const hrefOf = (legId: string) => `${base}?leg=${legId}`;
  const overviewHref = `${base}?leg=overview`;

  const asked = typeof query.leg === "string" ? query.leg : null;
  const current: LegStatus | null =
    asked === "overview"
      ? null
      : (summary.legs.find((l) => l.id === asked) ??
        summary.legs.find((l) => l.id === summary.nextLegId) ??
        null);
  const index = current ? summary.legs.indexOf(current) : -1;
  const next =
    index >= 0 ? (summary.legs.slice(index + 1).find((l) => l.state !== "unavailable") ?? null) : null;

  return (
    <main id="main" className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-4 py-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{trail.title}</h1>
        {trail.description && <p className="text-muted-foreground">{trail.description}</p>}
        {trail.status !== "PUBLISHED" && (
          <p className="text-sm font-medium">This Trail is a draft. Only you see it until you publish.</p>
        )}
      </div>

      <LtiHandoff signedIn={Boolean(joined && learner)} />
      <ScormBridge kind="trail" slug={trail.shareSlug} />
      {!joined || !learner ? (
        <>
          <p className="text-sm text-muted-foreground">
            {summary.totalCount} {summary.totalCount === 1 ? "section" : "sections"}
            {summary.maxScore > 0 && ` · ${summary.maxScore} points`}
            {view.inOrder && " · sections open in order"}
          </p>
          <TrailJoin
            slug={trail.shareSlug}
            learnerName={learner?.name ?? null}
            fromLms={Boolean(learner?.ltiUserId)}
          />
        </>
      ) : (
        <>
          <p className="text-sm" data-testid="trail-score">
            <span className="font-medium">
              {summary.maxScore > 0
                ? `Trail score: ${summary.score} of ${summary.maxScore} points`
                : "This Trail has no points"}
            </span>
            {" · "}
            {summary.doneCount} of {summary.totalCount} sections done
            {summary.ungraded > 0 &&
              ` · ${summary.ungraded} ${summary.ungraded === 1 ? "answer waits" : "answers wait"} on your instructor’s grading`}
          </p>

          <nav aria-label="Trail sections">
            <ol className="flex flex-wrap gap-2">
              {summary.legs.map((leg, i) => {
                const active = leg.id === current?.id;
                const label = `${i + 1}. ${leg.title}`;
                const state = legStateText(leg);
                const cls = `flex flex-col rounded-lg border px-3 py-1.5 text-sm ${
                  active ? "border-primary bg-primary/10" : "bg-card"
                }`;
                return (
                  <li key={leg.id}>
                    {canOpen(leg) ? (
                      <Link
                        href={hrefOf(leg.id)}
                        prefetch={false}
                        aria-current={active ? "step" : undefined}
                        className={`${cls} outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50`}
                      >
                        <span className="font-medium">{label}</span>
                        <span className="text-muted-foreground">{state}</span>
                      </Link>
                    ) : (
                      <span className={`${cls} text-muted-foreground`}>
                        <span className="font-medium">{label}</span>
                        <span>{state}</span>
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>

          {current ? (
            <Leg
              trail={trail}
              leg={current}
              number={index + 1}
              total={summary.legs.length}
              nextHref={next ? hrefOf(next.id) : null}
              overviewHref={overviewHref}
              blockedBy={
                summary.legs
                  .slice(0, Math.max(0, index))
                  .find((l) => l.state !== "done" && l.state !== "unavailable") ?? null
              }
              hrefOf={hrefOf}
            />
          ) : (
            <section
              aria-labelledby="overview-heading"
              className="flex max-w-2xl flex-col gap-3 rounded-lg border bg-card p-4"
            >
              <h2 id="overview-heading" className="text-lg font-semibold">
                {summary.complete ? "Trail complete" : "Trail overview"}
              </h2>
              {summary.complete ? (
                <p className="text-sm">
                  You finished every section.
                  {summary.maxScore > 0 && ` Your score is ${summary.score} of ${summary.maxScore} points.`}
                  {summary.ungraded > 0 && " The score rises as your instructor grades the waiting answers."}
                </p>
              ) : (
                <p className="text-sm">
                  {summary.doneCount} of {summary.totalCount} sections done. Pick a section above to continue.
                </p>
              )}
              {summary.nextLegId && (
                <Link
                  href={hrefOf(summary.nextLegId)}
                  prefetch={false}
                  className={`${linkButton} self-start`}
                >
                  Continue the Trail
                </Link>
              )}
            </section>
          )}

          <p className="text-sm text-muted-foreground">
            Signed in as {learner.name}. {!learner.ltiUserId && <NotYou name={learner.name} />}
          </p>
        </>
      )}
    </main>
  );
}

async function Leg({
  trail,
  leg,
  number,
  total,
  nextHref,
  overviewHref,
  blockedBy,
  hrefOf,
}: {
  trail: PlayableTrail;
  leg: LegStatus;
  number: number;
  total: number;
  nextHref: string | null;
  overviewHref: string;
  blockedBy: LegStatus | null;
  hrefOf: (legId: string) => string;
}) {
  const row = trail.legs.find((l) => l.id === leg.id);
  const heading = (
    <div className="flex flex-wrap items-center gap-2">
      <SectionHeading legId={leg.id}>
        Section {number} of {total}: {leg.title}
      </SectionHeading>
      <Badge variant="secondary">{LEG_LABELS[leg.type]}</Badge>
      {!leg.counts && leg.maxScore > 0 && <Badge variant="outline">Practice, not scored</Badge>}
    </div>
  );

  if (leg.state === "locked") {
    return (
      <section className="flex flex-col gap-3">
        {heading}
        <p className="max-w-2xl rounded-lg border bg-card p-4 text-sm">
          This section is locked. Finish the earlier sections first.
          {blockedBy && canOpen(blockedBy) && (
            <>
              {" "}
              <Link
                href={hrefOf(blockedBy.id)}
                prefetch={false}
                className="font-medium text-primary underline underline-offset-4"
              >
                Go to “{blockedBy.title}”
              </Link>
            </>
          )}
        </p>
      </section>
    );
  }

  const lesson =
    row && row.lessonId && leg.state !== "unavailable" ? await getPlayableLessonById(row.lessonId) : null;
  if (!row || leg.state === "unavailable" || (leg.type !== "TEXT_PAGE" && !lesson)) {
    return (
      <section className="flex flex-col gap-3">
        {heading}
        <p className="max-w-2xl rounded-lg border bg-card p-4 text-sm">
          This section is not available right now. Your instructor has been working on it. Try the next
          section.
        </p>
      </section>
    );
  }

  if (leg.type === "TEXT_PAGE") {
    return (
      <section className="flex flex-col gap-4">
        {heading}
        <Rich
          html={renderRichText(parseTextContent(row.content).html)}
          className="max-w-3xl rounded-lg border bg-card p-5 leading-relaxed"
        />
        {leg.done ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>You finished this page.</span>
            <Link href={nextHref ?? overviewHref} prefetch={false} className={linkButton}>
              {nextHref ? "Next section" : "Back to the Trail overview"}
            </Link>
          </div>
        ) : (
          <MarkRead slug={trail.shareSlug} legId={leg.id} nextHref={nextHref ?? overviewHref} />
        )}
      </section>
    );
  }

  const visitor = await getVisitor(lesson!);
  if (leg.type === "VIDEO_LESSON") {
    // The stand-in player is for automated tests only and never runs on Vercel.
    const fakePlayer = process.env.E2E_TEST_HOOKS === "1" && !process.env.VERCEL;
    return (
      <section className="flex flex-col gap-4">
        {heading}
        <LessonPlayer
          key={lesson!.id}
          lesson={toLessonView(lesson!)}
          visitor={visitor}
          fakePlayer={fakePlayer}
          trail={{ nextHref, overviewHref }}
        />
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      {heading}
      <QuizPlayer
        key={lesson!.id}
        slug={lesson!.shareSlug}
        visitor={visitor}
        questionCount={lesson!.interactions.length}
        points={leg.maxScore}
        nextHref={nextHref}
        overviewHref={overviewHref}
      />
    </section>
  );
}

export default function TrailPage({ params, searchParams }: PageProps<"/t/[slug]">) {
  return (
    <>
      <SiteHeader />
      <Suspense
        fallback={
          <main id="main" className="p-8 text-muted-foreground">
            <p role="status">Loading the Trail…</p>
          </main>
        }
      >
        <Trail params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}
