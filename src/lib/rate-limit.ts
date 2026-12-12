// Rate limit rules and the pure parts of the limiter. The counting lives in
// src/server/rate-limit.ts.

export type Rule = {
  /** Requests allowed inside one window */
  limit: number;
  windowSec: number;
  /**
   * A flood guard on a public form. A whole campus often shares one network address, so these
   * limits sit far above what one class produces. Automated tests scale them up.
   */
  floodGuard: boolean;
};

export const RULES = {
  /** New learner rows from the join forms and SCORM */
  join: { limit: 2000, windowSec: 600, floodGuard: true },
  /** Sign-in link requests from one address */
  signInAddress: { limit: 20, windowSec: 900, floodGuard: true },
  /** Sign-in link requests for one email */
  signInEmail: { limit: 5, windowSec: 900, floodGuard: true },
  /** LTI launches starting from one address. A class opens an assignment at the same minute. */
  ltiLogin: { limit: 600, windowSec: 60, floodGuard: true },
  /** Discussion posts by one learner */
  discussionPost: { limit: 20, windowSec: 60, floodGuard: false },
  /** Backup downloads by one instructor */
  backup: { limit: 6, windowSec: 3600, floodGuard: false },
  /** Lesson file imports by one instructor */
  importLesson: { limit: 60, windowSec: 3600, floodGuard: false },
  /** Learner record deletions by one instructor */
  deleteLearner: { limit: 60, windowSec: 3600, floodGuard: false },
} as const satisfies Record<string, Rule>;
export type RuleName = keyof typeof RULES;

/** Start of the fixed window that holds `now`. */
export function windowStart(now: number, windowSec: number): Date {
  const size = windowSec * 1000;
  return new Date(Math.floor(now / size) * size);
}

/** Whole seconds until the window ends, for the message. At least 1. */
export function retryAfterSec(now: number, windowSec: number): number {
  const size = windowSec * 1000;
  return Math.max(1, Math.ceil((Math.floor(now / size) * size + size - now) / 1000));
}

/** "about 2 minutes" for the message shown to a person. */
export function waitText(seconds: number): string {
  if (seconds < 60) return "a minute";
  const minutes = Math.ceil(seconds / 60);
  return `about ${minutes} minutes`;
}

/**
 * The caller's address from the proxy headers. Vercel sets `x-real-ip` and puts the real
 * client first in `x-forwarded-for`. On a host that does not overwrite these headers a caller
 * could choose its own bucket, so the limits by address are sound on Vercel only.
 */
export function clientAddress(headers: { get(name: string): string | null }): string {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (first || "unknown").slice(0, 64);
}
