"use client";

import { useEffect } from "react";
import { joinScorm, scormReport } from "@/app/scorm-actions";
import { SCORM_MESSAGES, scormPercent } from "@/lib/scorm/messages";

// Runs only when the page sits inside a Switchback SCORM package (the launcher adds ?scorm=1).
// It does two jobs: start the learner with the name from the LMS, and pass the score of record
// to the launcher, which hands it to the LMS.

const TOKEN_KEY = "sb_learner_token";
const MODE_KEY = "sb_scorm";
const TRIED_KEY = "sb_scorm_joined";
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

type Props = { kind: "lesson" | "trail"; slug: string; hasLearner: boolean };

export function ScormBridge({ kind, slug, hasLearner }: Props) {
  useEffect(() => {
    if (window.parent === window) return;
    const flagged = new URLSearchParams(window.location.search).get("scorm") === "1";
    // Links inside a Trail drop the flag from the address, so the tab remembers it.
    if (flagged) write(MODE_KEY, "1");
    if (!flagged && read(MODE_KEY) !== "1") return;

    let stopped = false;
    let last = "";
    const report = async () => {
      const result = await scormReport(kind, slug, read(TOKEN_KEY)).catch(() => null);
      if (stopped || !result) return;
      const message = {
        type: SCORM_MESSAGES.score,
        complete: result.complete,
        percent: scormPercent(result),
      };
      const key = JSON.stringify(message);
      if (key === last) return;
      last = key;
      // The launcher's address is not known here. The message holds only this learner's own score.
      window.parent.postMessage(message, "*");
    };

    const onMessage = async (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const data = event.data as { type?: unknown; name?: unknown } | null;
      if (!data || data.type !== SCORM_MESSAGES.learner) return;
      const name = typeof data.name === "string" ? data.name.trim() : "";
      // Join once per tab. If the browser then keeps no sign-in, the usual form shows.
      if (hasLearner || !name || read(TOKEN_KEY) || read(TRIED_KEY)) return;
      write(TRIED_KEY, "1");
      const joined = await joinScorm(kind, slug, name).catch(() => null);
      if (stopped || !joined?.ok) return;
      write(TOKEN_KEY, joined.token);
      window.location.reload();
    };

    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: SCORM_MESSAGES.ready }, "*");
    void report();
    const onProgress = () => void report();
    const onVisible = () => {
      if (document.visibilityState === "visible") void report();
    };
    window.addEventListener(PROGRESS_EVENT, onProgress);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(report, 30_000);
    return () => {
      stopped = true;
      window.removeEventListener("message", onMessage);
      window.removeEventListener(PROGRESS_EVENT, onProgress);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [kind, slug, hasLearner]);
  return null;
}
