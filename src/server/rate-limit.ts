import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { clientAddress, retryAfterSec, RULES, type RuleName, waitText, windowStart } from "@/lib/rate-limit";

// Rate limits kept in Postgres: no extra service, and every server instance shares the counts.
// A row holds a rule name and a keyed hash, never a raw address or email.

/** Automated tests sign in and join far more often than a person. Never active on Vercel. */
function multiplier(): number {
  if (process.env.E2E_TEST_HOOKS !== "1" || process.env.VERCEL) return 1;
  const value = Number(process.env.RATE_LIMIT_MULTIPLIER);
  return Number.isFinite(value) && value >= 1 ? Math.min(value, 1000) : 1;
}

function keyFor(rule: RuleName, subject: string): string {
  const secret = process.env.AUTH_SECRET ?? "";
  return `${rule}:${createHmac("sha256", `rate-limit:${secret}`).update(subject).digest("base64url").slice(0, 32)}`;
}

export type Limited = { ok: true } | { ok: false; error: string; retryAfterSec: number };

/**
 * Counts one request. Returns ok while the subject is inside the rule's limit. When the database
 * is unreachable the request goes through: a limit must never take the site down.
 */
export async function hit(rule: RuleName, subject: string): Promise<Limited> {
  const { limit, windowSec, floodGuard } = RULES[rule];
  const allowed = floodGuard ? limit * multiplier() : limit;
  const now = Date.now();
  const start = windowStart(now, windowSec);
  const key = keyFor(rule, subject);
  let count: number;
  try {
    const rows = await db.$queryRaw<{ count: number }[]>`
      INSERT INTO "RateLimit" ("key", "windowStart", "count") VALUES (${key}, ${start}, 1)
      ON CONFLICT ("key", "windowStart") DO UPDATE SET "count" = "RateLimit"."count" + 1
      RETURNING "count"`;
    count = rows[0]?.count ?? 1;
  } catch {
    return { ok: true };
  }
  // Old rows go now and then, so the table stays small. A failed sweep changes no answer.
  if (Math.random() < 0.02) {
    await db.rateLimit
      .deleteMany({ where: { windowStart: { lt: new Date(now - 24 * 60 * 60 * 1000) } } })
      .catch(() => undefined);
  }
  if (count <= allowed) return { ok: true };
  const wait = retryAfterSec(now, windowSec);
  return { ok: false, error: `Too many requests. Try again in ${waitText(wait)}.`, retryAfterSec: wait };
}

/** Counts one request against the caller's network address. For server actions and routes. */
export async function hitByAddress(rule: RuleName, requestHeaders?: Headers): Promise<Limited> {
  return hit(rule, clientAddress(requestHeaders ?? (await headers())));
}
