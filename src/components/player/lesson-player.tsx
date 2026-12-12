"use client";

import { announceProgress } from "@/components/player/scorm-bridge";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LMS_ENDED, useLmsTab } from "./lti-handoff";
import { NotesPanel } from "./notes-panel";
import { TranscriptPanel } from "./transcript-panel";
import {
  completeLesson,
  getDiscussion,
  getPollResults,
  joinLesson,
  leaveLesson,
  postToDiscussion,
  retakeLesson,
  saveProgress,
  startLesson,
  submitAnswer,
} from "@/app/l/[slug]/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { INTERACTION_LABELS, type JumpTarget } from "@/lib/interactions/schema";
import {
  afterJump,
  type EngineInteraction,
  type EngineState,
  initialState,
  remainingAtEnd,
  SKIP_TOLERANCE,
  step,
} from "@/lib/player/engine";
import type { ClipView, LessonView, SessionState, SubmitResult, Visitor } from "@/lib/player/types";
import { formatTimestamp } from "@/lib/time";
import { type CardApi, InteractionCard } from "./interaction-card";
import { createVideo, type VideoController } from "./video";

const TOKEN_KEY = "sb_learner_token";
const TICK_MS = 250;
const SAVE_MS = 10_000;
const SETTLE_MS = 1_000;

type Props = {
  lesson: LessonView;
  visitor: Visitor;
  fakePlayer: boolean;
  /** Set when the lesson plays as a section of a Trail: where to go after it is complete */
  trail?: { nextHref: string | null; overviewHref: string };
};

/** Where a clip should start when its player loads. */
type ClipLoad = { index: number; startSec: number; furthest: number; autoplay: boolean; nonce: number };

function readToken(): string | null {
  try {
    return window.sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function loadFor(lesson: LessonView, session: SessionState): ClipLoad {
  // A finished attempt replays from the beginning of the first clip.
  if (session.attempt.completed) {
    const startSec = lesson.clips[0]?.startSec ?? 0;
    return { index: 0, startSec, furthest: startSec, autoplay: false, nonce: 0 };
  }
  const index = Math.max(
    0,
    lesson.clips.findIndex((c) => c.position === session.attempt.clipPosition),
  );
  return {
    index,
    startSec: session.attempt.positionSec,
    furthest: session.attempt.furthestSec,
    autoplay: false,
    nonce: 0,
  };
}

/** The current clip's interactions, in the shape the engine reads. */
function engineInteractions(session: SessionState, clip: ClipView): EngineInteraction[] {
  const open = !session.attempt.completed;
  return session.interactions
    .filter((i) => i.clipPosition === clip.position)
    .map((i) => {
      const r = session.responses[i.id];
      return {
        id: i.id,
        timeSec: i.timeSec,
        position: i.position,
        needsResponse: open && (!r || r.canRetry),
      };
    });
}

export function LessonPlayer({ lesson, visitor, fakePlayer, trail }: Props) {
  const router = useRouter();
  const inTrail = Boolean(trail);
  const [session, setSession] = useState<SessionState | null>(
    visitor.kind === "active" ? visitor.session : null,
  );
  const [load, setLoad] = useState<ClipLoad | null>(() =>
    visitor.kind === "active" ? loadFor(lesson, visitor.session) : null,
  );
  const [queue, setQueue] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const [videoError, setVideoError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [completeFailed, setCompleteFailed] = useState(false);

  const tokenRef = useRef<string | null>(null);
  const controllerRef = useRef<VideoController | null>(null);
  const engineRef = useRef<EngineState | null>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const outlineRef = useRef<HTMLHeadingElement>(null);
  const sessionRef = useRef(session);
  const queueRef = useRef(queue);
  const loadRef = useRef(load);
  const endedRef = useRef(false);
  /** The video reached its end while questions were still waiting: finish after the last one. */
  const pendingEndRef = useRef(false);
  const rateRef = useRef(1);
  /** After the app moves the playhead, the loop waits this long for the real player to settle. */
  const settleUntilRef = useRef(0);
  const lastTickRef = useRef(0);
  const lastSaveRef = useRef(0);
  const announceCount = useRef(0);
  useEffect(() => {
    sessionRef.current = session;
    queueRef.current = queue;
    loadRef.current = load;
  });

  const clip: ClipView | null = load ? (lesson.clips[load.index] ?? null) : null;
  const completed = session?.attempt.completed ?? false;

  // Screen readers skip a repeated message, so each announcement is made unique.
  const announce = useCallback((message: string) => {
    announceCount.current += 1;
    setAnnouncement(`${message}${"​".repeat(announceCount.current % 2)}`);
  }, []);

  const begin = useCallback(
    (next: SessionState, byLearner = false) => {
      setSession(next);
      setQueue([]);
      setLoad({ ...loadFor(lesson, next), nonce: Date.now() });
      // The join form or the summary is gone now. Put focus on the panel that replaced it.
      if (!byLearner) return;
      window.setTimeout(() => outlineRef.current?.focus(), 0);
      announce("Lesson started. Play the video to begin.");
    },
    [lesson, announce],
  );

  // Fallback for browsers that block the cookie inside an iframe: resume from the stored token.
  useEffect(() => {
    tokenRef.current = readToken();
    if (visitor.kind !== "new" || !tokenRef.current) return;
    let cancelled = false;
    startLesson(lesson.slug, tokenRef.current)
      .then((s) => {
        if (s && !cancelled) begin(s);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [visitor.kind, lesson.slug, begin]);

  const persist = useCallback(
    async (position?: number) => {
      const current = sessionRef.current;
      const currentLoad = loadRef.current;
      const engine = engineRef.current;
      const controller = controllerRef.current;
      if (!current || current.attempt.completed || !currentLoad || !engine) return;
      const clipNow = lesson.clips[currentLoad.index];
      if (!clipNow) return;
      const now = Date.now();
      const seconds = lastSaveRef.current ? (now - lastSaveRef.current) / 1000 : 0;
      lastSaveRef.current = now;
      const positionSec = position ?? (controller ? await controller.getCurrentTime() : engine.prev);
      await saveProgress(
        lesson.slug,
        {
          clipPosition: clipNow.position,
          positionSec,
          furthestSec: engine.furthest,
          // Time counts only while the tab is visible.
          seconds: document.visibilityState === "visible" ? seconds : 0,
        },
        tokenRef.current,
      ).catch(() => undefined);
    },
    [lesson],
  );

  const finishClip = useCallback(async () => {
    const currentLoad = loadRef.current;
    if (!currentLoad || endedRef.current) return;
    endedRef.current = true;
    const next = lesson.clips[currentLoad.index + 1];
    if (next) {
      setLoad({
        index: currentLoad.index + 1,
        startSec: next.startSec,
        furthest: next.startSec,
        autoplay: true,
        nonce: Date.now(),
      });
      announce("Next part of the lesson.");
      return;
    }
    controllerRef.current?.pause();
    if (sessionRef.current?.attempt.completed) return;
    await persist();
    const done = await completeLesson(lesson.slug, tokenRef.current).catch(() => null);
    if (done) {
      setCompleteFailed(false);
      setSession(done);
      announce("Lesson complete. Your score is in the panel.");
      outlineRef.current?.focus();
      announceProgress();
      // Inside a Trail the section list and the combined score come from the server.
      if (inTrail) router.refresh();
    } else {
      // `endedRef` stays set so the loop does not retry on its own. The alert offers a retry.
      setCompleteFailed(true);
    }
  }, [lesson, announce, persist, inTrail, router]);

  /** The largest forward move that still counts as watching, given how long the timer slept. */
  const maxStep = useCallback(() => {
    const elapsed = lastTickRef.current ? (Date.now() - lastTickRef.current) / 1000 : 0;
    return Math.max(SKIP_TOLERANCE, elapsed * Math.max(1, rateRef.current) * 1.5 + 1);
  }, []);

  const openQuestions = useCallback(
    (ids: string[], at: number) => {
      const current = sessionRef.current;
      queueRef.current = ids;
      setQueue(ids);
      const first = current?.interactions.find((i) => i.id === ids[0]);
      announce(`Video paused. ${first ? INTERACTION_LABELS[first.type] : "Question"} in the panel.`);
      void persist(at);
    },
    [announce, persist],
  );

  // The video reported its own end. A drag to the end is still a skip, and questions placed
  // at the very end still open before the clip finishes.
  const handleEnded = useCallback(async () => {
    const controller = controllerRef.current;
    const engine = engineRef.current;
    const current = sessionRef.current;
    const currentLoad = loadRef.current;
    if (!controller || !engine || !current || !currentLoad) return;
    if (endedRef.current || queueRef.current.length > 0) return;
    const clipNow = lesson.clips[currentLoad.index];
    if (!clipNow) return;
    const cur = await controller.getCurrentTime();
    if (controllerRef.current !== controller) return;
    if (!lesson.settings.allowSkipAhead && cur > engine.furthest + maxStep()) {
      engineRef.current = { ...engine, prev: engine.furthest };
      settleUntilRef.current = Date.now() + SETTLE_MS;
      controller.seekTo(engine.furthest);
      announce("Skipping ahead is turned off for this lesson. The video moved back to where you left off.");
      return;
    }
    const waiting = remainingAtEnd(engine, clipNow, engineInteractions(current, clipNow));
    if (waiting.length > 0) {
      const at = Math.max(cur, engine.prev);
      engineRef.current = { prev: at, furthest: Math.max(engine.furthest, at) };
      pendingEndRef.current = true;
      controller.pause();
      openQuestions(waiting, at);
      return;
    }
    void finishClip();
  }, [lesson, announce, finishClip, maxStep, openQuestions]);

  /** A drag on the scrubber while a question is open is undone: back to the question's moment. */
  const holdAtQuestion = useCallback(async () => {
    const controller = controllerRef.current;
    const engine = engineRef.current;
    if (!controller || !engine) return;
    const cur = await controller.getCurrentTime();
    if (controllerRef.current !== controller || engineRef.current !== engine) return;
    if (Math.abs(cur - engine.prev) > 1) {
      settleUntilRef.current = Date.now() + SETTLE_MS;
      controller.seekTo(engine.prev);
    }
  }, []);

  const getToken = useCallback(() => tokenRef.current, []);
  const videoTime = useCallback(async () => {
    const controller = controllerRef.current;
    return controller ? controller.getCurrentTime() : null;
  }, []);

  /** A move asked for from the transcript. It follows the same rules as a drag on the scrubber. */
  const seekFromTranscript = useCallback(
    (sec: number): string | null => {
      const controller = controllerRef.current;
      const engine = engineRef.current;
      if (!controller || !engine) return "The video is not ready yet.";
      if (queueRef.current.length > 0) return "Answer the question in the panel first.";
      if (!lesson.settings.allowSkipAhead && sec > engine.furthest) {
        return "Skipping ahead is turned off for this lesson. Pick a line you have already watched.";
      }
      // Like a jump made by the app: a question right after the chosen line still opens.
      engineRef.current = { prev: sec - 0.01, furthest: engine.furthest };
      settleUntilRef.current = Date.now() + SETTLE_MS;
      controller.seekTo(sec);
      return null;
    },
    [lesson.settings.allowSkipAhead],
  );

  // Create the player for the current clip.
  const sessionId = session?.attempt.id;
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || !clip || !load || !sessionId) return;
    let cancelled = false;
    endedRef.current = false;
    pendingEndRef.current = false;
    rateRef.current = 1;
    lastTickRef.current = 0;
    engineRef.current = initialState(clip, load.startSec, load.furthest);
    lastSaveRef.current = Date.now();
    createVideo(
      mount,
      {
        provider: fakePlayer ? "FAKE" : clip.provider,
        videoRef: clip.videoRef,
        startSec: Math.max(clip.startSec, load.startSec),
        title: `Video: ${clip.title ?? lesson.title}`,
        durationSec: clip.durationSec,
      },
      {
        onPlay: () => {
          // The video stays paused, and stays put, while a question is open.
          if (queueRef.current.length > 0) {
            controllerRef.current?.pause();
            void holdAtQuestion();
            announce("Answer the question in the panel to continue the video.");
          }
        },
        onEnded: () => void handleEnded(),
        onRateChange: (rate) => {
          rateRef.current = rate;
          if (!lesson.settings.allowSpeedChange && rate !== 1) {
            rateRef.current = 1;
            controllerRef.current?.setRate(1);
            announce("Playback speed is locked for this lesson.");
          }
        },
        onError: (message) => setVideoError(message),
      },
    )
      .then((controller) => {
        if (cancelled) return controller.destroy();
        controllerRef.current = controller;
        setVideoError(null);
        if (load.autoplay) controller.play();
      })
      .catch((error: Error) => {
        if (!cancelled) setVideoError(error.message);
      });
    return () => {
      cancelled = true;
      controllerRef.current?.destroy();
      controllerRef.current = null;
    };
    // `load.nonce` changes whenever a new clip load is requested.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, load?.nonce, load?.index, fakePlayer]);

  // The playback loop: ask the player for the time and apply the engine's decisions.
  useEffect(() => {
    if (!clip || !sessionId) return;
    let busy = false;
    const timer = window.setInterval(async () => {
      const controller = controllerRef.current;
      const engine = engineRef.current;
      const current = sessionRef.current;
      const allowed = maxStep();
      lastTickRef.current = Date.now();
      // A real player needs a moment to finish a seek. Reading the time sooner returns the old
      // position and would trigger the same seek again and again.
      if (Date.now() < settleUntilRef.current) return;
      if (busy || !controller || !engine || !current || queueRef.current.length > 0 || endedRef.current)
        return;
      busy = true;
      try {
        const cur = await controller.getCurrentTime();
        if (controllerRef.current !== controller || queueRef.current.length > 0) return;
        const result = step(engine, cur, clip, engineInteractions(current, clip), {
          allowSkipAhead: lesson.settings.allowSkipAhead,
          maxStep: allowed,
        });
        engineRef.current = result.state;
        for (const action of result.actions) {
          if (action.type === "seek") {
            settleUntilRef.current = Date.now() + SETTLE_MS;
            controller.seekTo(action.to);
            if (action.to < cur && !lesson.settings.allowSkipAhead) {
              announce(
                "Skipping ahead is turned off for this lesson. The video moved back to where you left off.",
              );
            }
          } else if (action.type === "open") {
            controller.pause();
            if (Math.abs(cur - action.at) > 0.3) controller.seekTo(action.at);
            openQuestions(action.ids, action.at);
          } else {
            void finishClip();
          }
        }
      } finally {
        busy = false;
      }
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [clip, sessionId, lesson.settings.allowSkipAhead, announce, finishClip, maxStep, openQuestions]);

  // Save the position every few seconds and when the tab is hidden.
  useEffect(() => {
    if (!sessionId) return;
    const timer = window.setInterval(() => void persist(), SAVE_MS);
    const onHide = () => {
      if (document.visibilityState === "hidden") void persist();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [sessionId, persist]);

  // Move keyboard focus to the question when one opens.
  const activeId = queue[0];
  const hadActive = useRef(false);
  useEffect(() => {
    if (activeId) {
      hadActive.current = true;
      headingRef.current?.focus();
    } else if (hadActive.current) {
      // The question closed and the outline is back on screen: keep focus in the panel.
      hadActive.current = false;
      outlineRef.current?.focus();
    }
  }, [activeId]);

  const api: CardApi = useMemo(
    () => ({
      submit: (id, answer) => submitAnswer(lesson.slug, id, answer, tokenRef.current),
      pollResults: (id) => getPollResults(lesson.slug, id, tokenRef.current),
      discussion: (id) => getDiscussion(lesson.slug, id, tokenRef.current),
      post: (id, body, parentId) => postToDiscussion(lesson.slug, id, body, parentId, tokenRef.current),
    }),
    [lesson.slug],
  );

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

  function handleContinue(jump: JumpTarget | null) {
    const currentLoad = loadRef.current;
    const controller = controllerRef.current;
    if (!currentLoad) return;
    const rest = jump ? [] : queueRef.current.slice(1);
    queueRef.current = rest;
    setQueue(rest);
    if (rest.length > 0) return;
    const atEnd = pendingEndRef.current;
    pendingEndRef.current = false;
    if (atEnd && !jump) {
      void finishClip();
      return;
    }
    if (jump) {
      const targetIndex = lesson.clips.findIndex((c) => c.position === jump.clipPosition);
      if (targetIndex >= 0 && targetIndex !== currentLoad.index) {
        setLoad({
          index: targetIndex,
          startSec: jump.timeSec,
          furthest: jump.timeSec,
          autoplay: true,
          nonce: Date.now(),
        });
        announce(`Moving to ${formatTimestamp(jump.timeSec)} in another part of the lesson.`);
        return;
      }
      if (engineRef.current) engineRef.current = afterJump(engineRef.current, jump.timeSec);
      settleUntilRef.current = Date.now() + SETTLE_MS;
      controller?.seekTo(jump.timeSec);
      announce(`Moving to ${formatTimestamp(jump.timeSec)}. Video playing.`);
    } else {
      announce("Video playing.");
      // Resume from the question's moment, even if the scrubber was moved while it was open.
      void holdAtQuestion().then(() => controller?.play());
      return;
    }
    controller?.play();
  }

  async function handleRetake() {
    setStarting(true);
    const next = await retakeLesson(lesson.slug, tokenRef.current).catch(() => null);
    setStarting(false);
    if (next) {
      begin(next, true);
      announce("New attempt started. Your score was reset.");
    }
  }

  async function handleLeave() {
    await leaveLesson().catch(() => undefined);
    try {
      window.sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      // Storage is blocked, so there is nothing to clear.
    }
    window.location.reload();
  }

  const active = session?.interactions.find((i) => i.id === activeId);
  const answeredCount = session ? lesson.outline.filter((o) => session.responses[o.id]).length : 0;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(20rem,2fr)_minmax(0,3fr)]">
      <div className="flex min-w-0 flex-col gap-3 lg:order-2">
        <div className="aspect-video overflow-hidden rounded-lg border bg-black">
          {session ? (
            <div ref={mountRef} className="h-full w-full" />
          ) : (
            <div className="flex h-full items-center justify-center px-6 text-center text-sm text-white">
              The video appears here after you start the lesson.
            </div>
          )}
        </div>
        {videoError && (
          <p
            role="alert"
            className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
          >
            {videoError}
          </p>
        )}
        {completeFailed && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
          >
            <span>The lesson did not finish saving. Check your connection.</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setCompleteFailed(false);
                endedRef.current = false;
                void finishClip();
              }}
            >
              Try again
            </Button>
          </div>
        )}
        {session && (
          <p className="text-sm text-muted-foreground">
            Use the video’s own controls to play and pause. The video pauses on its own when a question comes
            up.
            {!lesson.settings.allowSkipAhead && " Skipping ahead is turned off."}
          </p>
        )}
        {session &&
          clip &&
          lesson.hasCaptions &&
          (lesson.settings.showCaptions || lesson.settings.showTranscript) && (
            <TranscriptPanel
              slug={lesson.slug}
              clipPosition={clip.position}
              clipStartSec={clip.startSec}
              showCaptions={lesson.settings.showCaptions}
              showTranscript={lesson.settings.showTranscript}
              getTime={videoTime}
              onSeek={seekFromTranscript}
            />
          )}
        {session && clip && lesson.settings.notesEnabled && (
          <NotesPanel
            slug={lesson.slug}
            clipPosition={clip.position}
            manyClips={lesson.clips.length > 1}
            getToken={getToken}
            getTime={videoTime}
            onSeek={seekFromTranscript}
          />
        )}
      </div>

      <aside
        aria-label="Lesson panel"
        className="flex min-w-0 flex-col gap-5 rounded-lg border bg-card p-4 lg:order-1"
      >
        <div role="status" aria-live="polite" className="sr-only" data-testid="announcer">
          {announcement}
        </div>

        {!session && (
          <JoinPanel
            lesson={lesson}
            visitor={visitor}
            starting={starting}
            onJoin={async (name, email) => {
              setStarting(true);
              const r = await joinLesson(lesson.slug, { name, email }).catch(() => null);
              setStarting(false);
              if (!r) return "Something went wrong. Try again.";
              if (!r.ok) return r.error;
              tokenRef.current = r.token;
              try {
                window.sessionStorage.setItem(TOKEN_KEY, r.token);
              } catch {
                // Storage is blocked. The cookie still works where cookies are allowed.
              }
              begin(r.session, true);
              return null;
            }}
            onLeave={handleLeave}
            onStart={async () => {
              setStarting(true);
              const s = await startLesson(lesson.slug, tokenRef.current).catch(() => null);
              setStarting(false);
              if (s) begin(s, true);
            }}
          />
        )}

        {session && active && (
          <InteractionCard
            key={`${active.id}:${session.attempt.id}`}
            interaction={active}
            previous={session.responses[active.id]}
            api={api}
            onResult={(result) => handleResult(active.id, result)}
            onContinue={handleContinue}
            headingRef={headingRef}
          />
        )}

        {session && !active && (
          <>
            {completed && (
              <section
                aria-labelledby="summary-heading"
                className="flex flex-col gap-2 rounded-lg border bg-secondary p-3"
              >
                <h2 id="summary-heading" className="text-base font-semibold">
                  Lesson complete
                </h2>
                <p className="text-sm">
                  Score: {session.attempt.score} of {session.attempt.maxScore} points.
                  {session.attempt.pendingPoints > 0 &&
                    ` ${session.attempt.pendingPoints} of those points wait on your instructor’s grading.`}
                </p>
                {session.interactions.some((i) => session.responses[i.id]?.comment) && (
                  <div className="flex flex-col gap-1">
                    <h3 className="text-sm font-semibold">Comments from your instructor</h3>
                    <ul className="flex flex-col gap-1 text-sm">
                      {session.interactions.map((i, index) => {
                        const comment = session.responses[i.id]?.comment;
                        return comment ? (
                          <li key={i.id} className="whitespace-pre-wrap">
                            <span className="font-medium">Question {index + 1}: </span>
                            {comment}
                          </li>
                        ) : null;
                      })}
                    </ul>
                  </div>
                )}
                {trail && (
                  <Link
                    href={trail.nextHref ?? trail.overviewHref}
                    className="self-start rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    {trail.nextHref ? "Next section" : "Back to the Trail overview"}
                  </Link>
                )}
                {session.canRetake && (
                  <div className="flex flex-col gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      className="self-start"
                      disabled={starting}
                      onClick={handleRetake}
                    >
                      Retake lesson
                    </Button>
                    <p className="text-sm text-muted-foreground">
                      A retake starts over and resets your score.
                    </p>
                  </div>
                )}
              </section>
            )}
            <section aria-labelledby="outline-heading" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2
                  id="outline-heading"
                  ref={outlineRef}
                  tabIndex={-1}
                  className="text-base font-semibold outline-none"
                >
                  Lesson outline
                </h2>
                <p className="text-sm text-muted-foreground">
                  {answeredCount} of {lesson.outline.length} done · {session.attempt.score} of{" "}
                  {session.attempt.maxScore} points
                </p>
              </div>
              <ol className="divide-y rounded-lg border">
                {lesson.outline.map((item) => {
                  const r = session.responses[item.id];
                  return (
                    <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                      <span className="flex min-w-0 items-center gap-3">
                        <span className="font-mono text-muted-foreground tabular-nums">
                          <span className="sr-only">At </span>
                          {formatTimestamp(item.timeSec)}
                        </span>
                        <span className="truncate">{INTERACTION_LABELS[item.type]}</span>
                      </span>
                      <span className="shrink-0 text-muted-foreground">
                        {!r && (item.points > 0 ? `${item.points} pt` : "")}
                        {r &&
                          item.points > 0 &&
                          r.state !== "pending" &&
                          `${r.score ?? 0} of ${item.points} pt`}
                        {r && r.state === "pending" && "Waiting for grade"}
                        {r && item.points === 0 && "Done"}
                      </span>
                    </li>
                  );
                })}
              </ol>
              {!inTrail && (
                <p className="text-sm text-muted-foreground">
                  Signed in as {session.learnerName}.{" "}
                  {!session.fromLms && <NotYou name={session.learnerName} onLeave={handleLeave} />}
                </p>
              )}
            </section>
          </>
        )}
      </aside>
    </div>
  );
}

/** Lets the next person on a shared computer start as themselves. */
function NotYou({ name, onLeave }: { name: string; onLeave: () => void }) {
  return (
    <button type="button" onClick={onLeave} className="font-medium text-primary underline underline-offset-4">
      Not {name}? Start as someone else
    </button>
  );
}

function JoinPanel({
  lesson,
  visitor,
  starting,
  onJoin,
  onStart,
  onLeave,
}: {
  lesson: LessonView;
  visitor: Visitor;
  starting: boolean;
  onJoin: (name: string, email: string) => Promise<string | null>;
  onStart: () => void;
  onLeave: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const lmsTab = useLmsTab();
  const total = lesson.outline.reduce((sum, o) => sum + o.points, 0);
  const summary = (
    <p className="text-sm text-muted-foreground">
      {lesson.outline.length} {lesson.outline.length === 1 ? "interaction" : "interactions"} · {total} points
      {lesson.settings.allowRetakes ? " · retakes allowed" : ""}
    </p>
  );

  if (visitor.kind === "returning") {
    return (
      <section aria-labelledby="join-heading" className="flex flex-col gap-3">
        <h2 id="join-heading" className="text-base font-semibold">
          Welcome back, {visitor.learnerName}
        </h2>
        {summary}
        <Button type="button" className="self-start" disabled={starting} onClick={onStart}>
          {starting ? "Starting…" : "Start lesson"}
        </Button>
        {!visitor.fromLms && (
          <p className="text-sm text-muted-foreground">
            <NotYou name={visitor.learnerName} onLeave={onLeave} />
          </p>
        )}
      </section>
    );
  }

  // A tab opened from the LMS with no learner means the 24 hour sign-in ended. The form would
  // make a second record with no link to the course, so the score would never reach it.
  if (lmsTab) {
    return (
      <section aria-labelledby="join-heading" className="flex flex-col gap-3">
        <h2 id="join-heading" className="text-base font-semibold">
          Open this lesson from your course
        </h2>
        <p role="alert" data-testid="lti-ended" className="text-sm">
          {LMS_ENDED}
        </p>
      </section>
    );
  }

  return (
    <section aria-labelledby="join-heading" className="flex flex-col gap-3">
      <h2 id="join-heading" className="text-base font-semibold">
        Start the lesson
      </h2>
      {summary}
      <form
        className="flex flex-col gap-3"
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setError(await onJoin(String(data.get("name") ?? ""), String(data.get("email") ?? "")));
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
          <p
            role="alert"
            className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
          >
            {error}
          </p>
        )}
        <Button type="submit" className="self-start" disabled={starting}>
          {starting ? "Starting…" : "Start lesson"}
        </Button>
      </form>
      <Badge variant="secondary" className="self-start">
        Progress saves as you go
      </Badge>
    </section>
  );
}
