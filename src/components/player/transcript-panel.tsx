"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { loadTranscript } from "@/app/l/[slug]/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  activeCueIndex,
  cueClock,
  currentCueIndex,
  highlight,
  searchCues,
  spokenClock,
  type TranscriptTrack,
} from "@/lib/player/transcript";

// Captions and the searchable transcript for the learner. Both sit under the video. Nothing is
// drawn over the player, and the player's own caption button keeps working.

type Props = {
  slug: string;
  /** Position of the video part on screen */
  clipPosition: number;
  showCaptions: boolean;
  showTranscript: boolean;
  /** Current video time, or null while the player is not ready */
  getTime: () => Promise<number | null>;
  /** Moves the video. Returns a plain sentence when the move is refused. */
  onSeek: (sec: number) => string | null;
};

const CAPTIONS_KEY = "switchback-captions";
const POLL_MS = 300;
const selectClass =
  "h-8 rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

function validLang(language: string): string | undefined {
  return /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(language) ? language : undefined;
}

export function TranscriptPanel({
  slug,
  clipPosition,
  showCaptions,
  showTranscript,
  getTime,
  onSeek,
}: Props) {
  const id = useId();
  const [tracks, setTracks] = useState<TranscriptTrack[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [language, setLanguage] = useState("");
  const [captionsOn, setCaptionsOn] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [follow, setFollow] = useState(true);
  const [time, setTime] = useState(0);
  const [note, setNote] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    loadTranscript(slug)
      .then((result) => {
        if (cancelled) return;
        setTracks(result);
        // The learner's own choice from an earlier visit.
        setCaptionsOn(window.localStorage.getItem(CAPTIONS_KEY) === "on");
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const track = tracks?.find((t) => t.language === language) ?? tracks?.[0];
  const cues = useMemo(() => track?.clips[clipPosition] ?? [], [track, clipPosition]);
  const watching = (showCaptions && captionsOn) || (showTranscript && open);

  // Follow the video while captions or the transcript are on screen.
  useEffect(() => {
    if (!watching || cues.length === 0) return;
    let busy = false;
    const timer = window.setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const now = await getTime();
        if (now !== null) setTime(now);
      } finally {
        busy = false;
      }
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [watching, cues, getTime]);

  const captionIndex = activeCueIndex(cues, time);
  const currentIndex = currentCueIndex(cues, time);
  const searching = query.trim() !== "";
  const hits = useMemo(() => searchCues(cues, query), [cues, query]);
  const shown = searching ? hits : cues.map((_, i) => i);

  // Keep the line being spoken in view, inside the list only. The page itself never scrolls.
  useEffect(() => {
    const list = listRef.current;
    if (!list || !open || !follow || searching || currentIndex < 0) return;
    const item = list.querySelector<HTMLElement>(`[data-cue="${currentIndex}"]`);
    if (!item) return;
    const top = item.offsetTop - list.offsetTop;
    if (top < list.scrollTop || top + item.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = Math.max(0, top - list.clientHeight / 3);
    }
  }, [currentIndex, open, follow, searching]);

  if (failed) {
    return (
      <p role="status" className="text-sm">
        Captions did not load. Reload the page to try again.
      </p>
    );
  }
  if (!tracks || tracks.length === 0 || !track) return null;

  const lang = validLang(track.language);
  const toggleCaptions = () => {
    const next = !captionsOn;
    setCaptionsOn(next);
    try {
      window.localStorage.setItem(CAPTIONS_KEY, next ? "on" : "off");
    } catch {
      // Private browsing: the choice lasts for this visit only.
    }
  };
  const jump = (index: number) => {
    const refused = onSeek(cues[index].startSec);
    setNote(refused ?? `Video moved to ${spokenClock(cues[index].startSec)}.`);
    if (!refused) setTime(cues[index].startSec);
  };

  return (
    <div className="flex flex-col gap-3" data-testid="transcript-panel">
      {showCaptions && captionsOn && (
        <p
          data-testid="caption-line"
          lang={lang}
          className="flex min-h-14 items-center justify-center rounded-md bg-black px-3 py-2 text-center text-base text-white"
        >
          {captionIndex >= 0 ? cues[captionIndex].text : ""}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {showCaptions && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-pressed={captionsOn}
            onClick={toggleCaptions}
          >
            Captions under the video
          </Button>
        )}
        {showTranscript && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={open}
            aria-controls={`${id}-transcript`}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? "Hide transcript" : "Show transcript"}
          </Button>
        )}
        {tracks.length > 1 && (
          <span className="flex items-center gap-2">
            <Label htmlFor={`${id}-language`}>Language</Label>
            <select
              id={`${id}-language`}
              className={selectClass}
              value={track.language}
              onChange={(e) => setLanguage(e.target.value)}
            >
              {tracks.map((t) => (
                <option key={t.language} value={t.language}>
                  {t.label}
                </option>
              ))}
            </select>
          </span>
        )}
      </div>

      {showTranscript && (
        <section
          id={`${id}-transcript`}
          hidden={!open}
          aria-labelledby={`${id}-heading`}
          className="flex flex-col gap-3 rounded-lg border bg-card p-4"
        >
          <h2 id={`${id}-heading`} className="text-lg font-semibold">
            Transcript
          </h2>
          {cues.length === 0 ? (
            <p className="text-sm">This part of the video has no transcript.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
                <div className="flex min-w-48 flex-1 flex-col gap-1.5">
                  <Label htmlFor={`${id}-search`}>Search the transcript</Label>
                  <Input
                    id={`${id}-search`}
                    type="search"
                    value={query}
                    maxLength={100}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                <label className="flex h-8 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={follow}
                    onChange={(e) => setFollow(e.target.checked)}
                  />
                  Follow the video
                </label>
              </div>
              <p role="status" aria-live="polite" className="min-h-5 text-sm" data-testid="transcript-status">
                {searching &&
                  (hits.length === 0
                    ? "No lines match."
                    : hits.length === 1
                      ? "1 line matches."
                      : `${hits.length} lines match.`)}
              </p>
              <p role="status" aria-live="polite" className="min-h-5 text-sm" data-testid="transcript-note">
                {note}
              </p>
              <div
                ref={listRef}
                lang={lang}
                className="relative max-h-80 overflow-y-auto rounded-md border"
                data-testid="transcript-list"
              >
                <ol className="flex flex-col">
                  {shown.map((index) => {
                    const cue = cues[index];
                    const current = index === currentIndex;
                    return (
                      <li key={index} data-cue={index}>
                        <button
                          type="button"
                          aria-current={current ? "true" : undefined}
                          onClick={() => jump(index)}
                          className={`flex w-full gap-3 px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50 ${
                            current
                              ? "border-l-4 border-primary bg-muted font-medium"
                              : "border-l-4 border-transparent"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className="w-14 shrink-0 tabular-nums text-muted-foreground"
                          >
                            {cueClock(cue.startSec)}
                          </span>
                          <span className="sr-only">{spokenClock(cue.startSec)}.</span>
                          <span>
                            {highlight(cue.text, query).map((part, n) =>
                              part.hit ? (
                                <mark key={n} className="rounded-sm bg-[#fab24d] px-0.5 text-black">
                                  {part.text}
                                </mark>
                              ) : (
                                <span key={n}>{part.text}</span>
                              ),
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>
              <p className="text-sm text-muted-foreground">Pick a line to move the video to that moment.</p>
            </>
          )}
        </section>
      )}
    </div>
  );
}
