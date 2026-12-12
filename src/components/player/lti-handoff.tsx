"use client";

import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { claimLearner } from "@/app/lti-actions";

// A launch from the LMS ends with the learner's sign-in token after "#" in the address. Browsers
// that block the cookie inside the LMS frame need it: this component moves the token into the
// tab's storage, where the player looks, and takes it out of the address. It renders before the
// player so the token is in place when the player starts.
//
// A page that reads the learner from the cookie only (the Trail page) passes `signedIn`. When
// the server did not see the learner, the cookie is set once more from the token. When the
// browser still refuses it, the learner gets a link that opens the page in its own tab, where
// the cookie is allowed.

const TOKEN_KEY = "sb_learner_token";
const LTI_KEY = "sb_lti";
const TRIED_KEY = "sb_lti_tried";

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

export const LMS_ENDED =
  "Your sign-in from your course ended. Go back to your course and open this activity again. Your saved work is waiting.";

const noSubscribe = () => () => undefined;
/** True in a tab that an LMS launch opened. False on the server and in every other tab. */
export function useLmsTab(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => read(LTI_KEY) === "1",
    () => false,
  );
}

export function LtiHandoff({ signedIn = true }: { signedIn?: boolean }) {
  const [blockedLink, setBlockedLink] = useState<string | null>(null);
  // The token from the course is past its 24 hours (or no longer valid).
  const [ended, setEnded] = useState(false);

  useLayoutEffect(() => {
    const match = /^#lt=([A-Za-z0-9._-]+)$/.exec(window.location.hash);
    if (match) {
      write(TOKEN_KEY, match[1]);
      write(LTI_KEY, "1");
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    const token = match?.[1] ?? (read(LTI_KEY) === "1" ? read(TOKEN_KEY) : null);
    if (signedIn || !token) return;
    const here = window.location.pathname + window.location.search;
    if (read(TRIED_KEY) === token) {
      // The cookie was set once already and the browser did not keep it.
      const link = `${here}#lt=${token}`;
      queueMicrotask(() => setBlockedLink(link));
      return;
    }
    write(TRIED_KEY, token);
    let stopped = false;
    claimLearner(token)
      .then((result) => {
        if (stopped) return;
        if (!result.ok) setEnded(true);
        else if (read(TRIED_KEY) === token) window.location.reload();
        else setBlockedLink(`${here}#lt=${token}`);
      })
      .catch(() => undefined);
    return () => {
      stopped = true;
    };
  }, [signedIn]);

  if (ended) {
    return (
      <p
        role="alert"
        data-testid="lti-ended"
        className="max-w-2xl rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
      >
        {LMS_ENDED} Do not fill in the form below.
      </p>
    );
  }
  if (!blockedLink) return null;
  return (
    <p
      role="alert"
      data-testid="lti-blocked"
      className="max-w-2xl rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
    >
      Your browser blocks the sign-in from your course inside this frame. Do not fill in the form below.{" "}
      <a href={blockedLink} target="_blank" rel="noopener" className="underline underline-offset-4">
        Open this activity in a new tab
      </a>{" "}
      to continue as yourself. Your score still goes to your course.
    </p>
  );
}
