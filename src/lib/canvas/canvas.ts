import { z } from "zod";

// Framework-free pieces of "Send to Canvas": the Canvas address check, the embed code, the record
// of what was sent and the matching of Switchback learners to Canvas students.

// ---------- Canvas address ----------

export type BaseUrlOptions = {
  /** Extra host names the owner allows, for a school with its own Canvas domain. */
  extraHosts?: string[];
  /** Local test runs talk to a stand-in Canvas on this machine. */
  allowLocal?: boolean;
};

/**
 * Turns what the instructor typed into the Canvas origin, or null when the address is not a
 * Canvas site Switchback will call. The server sends the instructor's token to this address, so
 * the check is strict: https only, an instructure.com host (or one the owner listed), no port,
 * no sign-in details.
 */
export function canvasBaseUrl(input: string, options: BaseUrlOptions = {}): string | null {
  const raw = input.trim();
  if (!raw || raw.length > 200) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (options.allowLocal && url.protocol === "http:" && (host === "localhost" || host === "127.0.0.1")) {
    return url.origin;
  }
  if (url.protocol !== "https:" || url.port) return null;
  const extra = (options.extraHosts ?? []).map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (!host.endsWith(".instructure.com") && !extra.includes(host)) return null;
  return url.origin;
}

/** The address of the next page of a Canvas list, from the Link header. Same site only. */
export function nextPage(linkHeader: string | null, baseUrl: string): string | null {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(",")) {
    const match = /<([^>]+)>\s*;\s*rel="next"/.exec(part);
    if (!match) continue;
    try {
      const url = new URL(match[1]);
      return url.origin === baseUrl ? url.toString() : null;
    } catch {
      return null;
    }
  }
  return null;
}

// ---------- Embed code ----------

export const escapeAttr = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * The iframe for a Canvas page. The second line is a plain link: it helps when a browser blocks
 * the frame, and gives screen reader users a way to open the activity in its own tab.
 */
export function embedCode(link: string, title: string, height = 760): string {
  const safeLink = escapeAttr(link);
  const safeTitle = escapeAttr(title.trim() || "Switchback activity");
  return (
    `<iframe src="${safeLink}" title="${safeTitle}" width="100%" height="${height}" style="border:0" ` +
    `allow="fullscreen; autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>\n` +
    `<p><a href="${safeLink}" target="_blank" rel="noopener">Open “${safeTitle}” in a new tab</a></p>`
  );
}

// ---------- The record of a send ----------

export const pushSummarySchema = z.object({
  kind: z.enum(["lesson", "trail"]),
  targetId: z.string().min(1).max(100),
  title: z.string().max(300),
  courseName: z.string().max(300),
  moduleName: z.string().max(300).nullable(),
  pageUrl: z.string().max(1000).nullable(),
  /** Set when the send created a gradebook column */
  assignmentId: z.string().max(40).nullable(),
  assignmentUrl: z.string().max(1000).nullable(),
  points: z.number().min(0),
  /** ISO time of the newest grade push */
  gradesSentAt: z.string().max(40).nullable().default(null),
  gradesSentCount: z.number().int().min(0).default(0),
  /** The Canvas site the items live on. Grades go only to this site. */
  baseUrl: z.string().max(300).nullable().default(null),
});
export type PushSummary = z.infer<typeof pushSummarySchema>;

export function parsePushSummary(value: unknown): PushSummary | null {
  const parsed = pushSummarySchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** What the screens show for one earlier send. Holds no token. */
export type CanvasSend = {
  id: string;
  createdAt: string;
  /** "created", or "partial" when Canvas refused a later step */
  status: string;
  courseId: string;
} & PushSummary;

export type CanvasCourse = { id: string; name: string; code: string | null };
export type CanvasModule = { id: string; name: string };

// ---------- Grades ----------

export type CanvasStudent = { id: string; name: string; email: string | null; loginId: string | null };
export type GradeRow = {
  name: string;
  email: string | null;
  score: number;
  final: boolean;
  /** More than one sign-in used this email. A learner types their own email, so this needs a look. */
  shared?: boolean;
};
export type GradePlan = {
  /** Canvas user ID and score, one entry per matched learner with a final score */
  grades: { userId: string; score: number }[];
  /** Final scores with no Canvas student behind them */
  unmatched: { name: string; email: string | null }[];
  /** Emails used by more than one sign-in. Held back for the instructor to check. */
  review: { name: string; email: string | null }[];
  /** Learners still working or waiting on a manual grade. Nothing is sent for them. */
  waiting: number;
};

const norm = (value: string | null | undefined) => (value ?? "").trim().toLowerCase();

/**
 * Pairs Switchback learners with Canvas students by email. A Canvas student matches on the
 * email Canvas shows or on the login name. An email that fits two Canvas students matches
 * neither, so a score never lands on the wrong person.
 */
export function planGrades(rows: GradeRow[], students: CanvasStudent[]): GradePlan {
  const byEmail = new Map<string, string | null>();
  for (const student of students) {
    for (const key of new Set([norm(student.email), norm(student.loginId)])) {
      if (!key) continue;
      const seen = byEmail.get(key);
      byEmail.set(key, seen === undefined || seen === student.id ? student.id : null);
    }
  }
  // Learners type their own email. When one email shows up on more than one sign-in, a score
  // might belong to someone else, so nothing is sent for that email.
  const seen = new Map<string, number>();
  for (const row of rows) {
    const key = norm(row.email);
    if (key) seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const plan: GradePlan = { grades: [], unmatched: [], review: [], waiting: 0 };
  const used = new Set<string>();
  for (const row of rows) {
    if (row.shared || (seen.get(norm(row.email)) ?? 0) > 1) {
      plan.review.push({ name: row.name, email: row.email });
      continue;
    }
    if (!row.final) {
      plan.waiting += 1;
      continue;
    }
    const userId = byEmail.get(norm(row.email)) ?? null;
    if (!userId || used.has(userId)) {
      plan.unmatched.push({ name: row.name, email: row.email });
      continue;
    }
    used.add(userId);
    plan.grades.push({ userId, score: row.score });
  }
  return plan;
}
