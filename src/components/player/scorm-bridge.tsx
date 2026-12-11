"use client";

import { useEffect } from "react";
import { scormEnter, scormReport } from "@/app/scorm-actions";
import { SCORM_MESSAGES, scormPercent } from "@/lib/scorm/messages";

// Runs only when the page sits inside a Switchback SCORM package (the launcher adds ?scorm=1).
// It does two jobs: make sure the learner in this browser is the LMS student who opened the
// package, and pass that learner's score of record to the launcher, which hands it to the LMS.

const TOKEN_KEY = "sb_learner_token";
const WHO_KEY = "sb_scorm_who";
const MODE_KEY = "sb_scorm";
/** Added to the address after a new learner was made, so a reload never makes a second one. */
const JOINED_PARAM = "sj";
/** Other parts of the page fire this when the learner finishes something. */
export const PROGRESS_EVENT = "switchback:progress";

export function announceProgress() {
  window.dispatchEvent(new Event(PROGRESS_EVENT));
}

const read = (key: string) => {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Storage is blocked. The cookie still works where cookies are allowed.
  }
};

type Props = { kind: "lesson" | "trail"; slug: string };

export function ScormBridge({ kind, slug }: Props) {
  useEffect(() => {
    if (window.parent === window) return;
    const params = new URLSearchParams(window.location.search);
    const flagged = params.get("scorm") === "1";
    // Links inside a Trail drop the flag from the address, so the tab remembers it.
    if (flagged) write(MODE_KEY, "1");
    if (!flagged && read(MODE_KEY) !== "1") return;

    let stopped = false;
    let entered = false;
    let last = "";
    let done = false;
    let timer = 0;

    const report = async () => {
      // Nothing is reported until the learner is known to be this LMS student.
      if (!entered || stopped) return;
      const result = await scormReport(kind, slug, read(TOKEN_KEY)).catch(() => null);
      if (stopped || !result) return;
      const message = {
        type: SCORM_MESSAGES.score,
        complete: result.complete,
        percent: scormPercent(result),
      };
      const key = JSON.stringify(message);
      if (key !== last) {
        last = key;
        // The launcher's address is not known here. The message holds only this learner's own score.
        window.parent.postMessage(message, "*");
      }
      // A finished score needs no more polling. A later change still arrives through the events.
      if (result.complete && !done) {
        done = true;
        window.clearInterval(timer);
      }
    };

    const onMessage = async (event: MessageEvent) => {
      if (event.source !== window.parent || entered) return;
      const data = event.data as { type?: unknown; name?: unknown; id?: unknown; tracked?: unknown } | null;
      if (!data || data.type !== SCORM_MESSAGES.learner || data.tracked !== true) return;
      const id = typeof data.id === "string" ? data.id : "";
      const name = typeof data.name === "string" ? data.name : "";
      if (!id) return;
      // One new learner per visit at most: after the reload the address carries the marker.
      const mayCreate = params.get(JOINED_PARAM) !== "1";
      const result = await scormEnter(
        kind,
        slug,
        { id, name },
        { token: read(TOKEN_KEY), who: read(WHO_KEY) },
        mayCreate,
      ).catch(() => null);
      if (stopped || !result || result.status === "none") return;
      if (result.status === "created") {
        write(TOKEN_KEY, result.token);
        write(WHO_KEY, result.who);
        const next = new URL(window.location.href);
        next.searchParams.set("scorm", "1");
        next.searchParams.set(JOINED_PARAM, "1");
        window.location.replace(next.toString());
        return;
      }
      entered = true;
      void report();
    };

    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: SCORM_MESSAGES.ready }, "*");
    const onProgress = () => void report();
    const onVisible = () => {
      if (document.visibilityState === "visible") void report();
    };
    window.addEventListener(PROGRESS_EVENT, onProgress);
    document.addEventListener("visibilitychange", onVisible);
    timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void report();
    }, 30_000);
    return () => {
      stopped = true;
      window.removeEventListener("message", onMessage);
      window.removeEventListener(PROGRESS_EVENT, onProgress);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [kind, slug]);
  return null;
}
