import "server-only";
import {
  canvasBaseUrl,
  type CanvasCourse,
  type CanvasModule,
  type CanvasSend,
  type CanvasStudent,
  embedCode,
  type GradeRow,
  nextPage,
  escapeAttr,
  parsePushSummary,
  planGrades,
  type PushSummary,
  pushSummarySchema,
} from "@/lib/canvas/canvas";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { countedAttempt } from "@/lib/gradebook/summary";
import type { Instructor } from "./editor";
import { getGradebook } from "./gradebook";
import { getTrailGrades } from "./trails";

// "Send to Canvas": the instructor connects their own Canvas access token, and Switchback uses
// the Canvas REST API on their behalf. The token is stored encrypted, is sent only to the
// Canvas address checked by canvasBaseUrl, and never reaches the browser or a log.

type Fail = { ok: false; error: string };
const fail = (error: string): Fail => ({ ok: false, error });
const NOT_CONNECTED = "Connect your Canvas account first.";
const CANVAS_ID = /^\d{1,20}$/;
const TIMEOUT_MS = 8000;
const MAX_PAGES = 20;
const UNREADABLE = "Canvas sent an answer Switchback did not understand.";

function urlOptions() {
  return {
    extraHosts: (process.env.CANVAS_EXTRA_HOSTS ?? "").split(","),
    // The stand-in Canvas of the test run. This can never apply on Vercel.
    allowLocal: process.env.E2E_TEST_HOOKS === "1" && !process.env.VERCEL,
  };
}

// ---------- Talking to Canvas ----------

type Conn = { baseUrl: string; token: string };
type Reply<T> = { ok: true; data: T; next: string | null } | Fail;

function problem(status: number): string {
  if (status === 401) return "Canvas refused the access token. Create a new token and connect again.";
  if (status === 403) {
    return "Canvas refused the request. Your account lacks permission in the course, or Canvas is limiting requests. Wait a minute and try again.";
  }
  if (status === 404) return "Canvas did not find the course or item. Reload and try again.";
  if (status === 429) return "Canvas is busy. Wait a minute and try again.";
  return `Canvas answered with an error (${status}). Try again.`;
}

async function call<T>(conn: Conn, method: string, pathOrUrl: string, body?: unknown): Promise<Reply<T>> {
  const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${conn.baseUrl}/api/v1${pathOrUrl}`;
  // The token goes to the connected Canvas site and nowhere else.
  if (new URL(url).origin !== conn.baseUrl) return fail("Canvas sent an unexpected address.");
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${conn.token}`,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return fail("Canvas did not answer. Check the Canvas address and try again.");
  }
  if (!response.ok) return fail(problem(response.status));
  try {
    const data = (await response.json()) as T;
    return { ok: true, data, next: nextPage(response.headers.get("link"), conn.baseUrl) };
  } catch {
    return fail("Canvas sent an answer Switchback did not understand.");
  }
}

/** Reads every page of a Canvas list. */
async function list<T>(conn: Conn, path: string): Promise<{ ok: true; data: T[] } | Fail> {
  const all: T[] = [];
  let next: string | null = path;
  for (let page = 0; next && page < MAX_PAGES; page += 1) {
    const reply: Reply<T[]> = await call<T[]>(conn, "GET", next);
    if (!reply.ok) return reply;
    if (!Array.isArray(reply.data)) return fail("Canvas sent an answer Switchback did not understand.");
    all.push(...reply.data);
    next = reply.next;
  }
  // A cut-off list would read as missing students, so say so.
  if (next) return fail("This Canvas list is too long for Switchback to read.");
  return { ok: true, data: all };
}

const text = (value: unknown, max = 300) => (typeof value === "string" ? value.slice(0, max) : "");
const canvasId = (value: unknown) =>
  typeof value === "number" || typeof value === "string" ? String(value) : "";

// ---------- Connection ----------

export type CanvasStatus = { baseUrl: string; connectedAt: string } | null;

export async function getCanvasStatus(instructor: Instructor): Promise<CanvasStatus> {
  const row = await db.canvasConnection.findUnique({
    where: { userId: instructor.id },
    select: { baseUrl: true, createdAt: true },
  });
  return row ? { baseUrl: row.baseUrl, connectedAt: row.createdAt.toISOString() } : null;
}

async function connectionFor(instructor: Instructor): Promise<Conn | null> {
  const row = await db.canvasConnection.findUnique({ where: { userId: instructor.id } });
  if (!row) return null;
  // The address is checked again on every use, in case the allowed hosts changed.
  const baseUrl = canvasBaseUrl(row.baseUrl, urlOptions());
  if (!baseUrl) return null;
  try {
    return { baseUrl, token: decryptSecret(row.tokenCiphertext) };
  } catch {
    return null;
  }
}

/** Checks the token against Canvas, then stores it encrypted. */
export async function connectCanvas(
  instructor: Instructor,
  rawUrl: string,
  rawToken: string,
): Promise<{ ok: true; canvasName: string } | Fail> {
  const baseUrl = canvasBaseUrl(rawUrl, urlOptions());
  if (!baseUrl) {
    return fail("Enter your school's Canvas address, for example usu.instructure.com.");
  }
  const token = rawToken.trim();
  if (token.length < 10 || token.length > 500 || /\s/.test(token)) {
    return fail("Paste the access token exactly as Canvas showed it.");
  }
  const me = await call<{ id?: unknown; name?: unknown }>({ baseUrl, token }, "GET", "/users/self");
  if (!me.ok) return me;
  if (!canvasId(me.data?.id)) return fail(UNREADABLE);
  const tokenCiphertext = encryptSecret(token);
  await db.canvasConnection.upsert({
    where: { userId: instructor.id },
    create: { userId: instructor.id, baseUrl, tokenCiphertext },
    update: { baseUrl, tokenCiphertext, createdAt: new Date() },
  });
  return { ok: true, canvasName: text(me.data.name) };
}

/** Forgets the token. Records of earlier sends stay, so their links still show. */
export async function disconnectCanvas(instructor: Instructor): Promise<{ ok: true }> {
  await db.canvasConnection.deleteMany({ where: { userId: instructor.id } });
  return { ok: true };
}

// ---------- Courses and modules ----------

export async function listCourses(
  instructor: Instructor,
): Promise<{ ok: true; courses: CanvasCourse[] } | Fail> {
  const conn = await connectionFor(instructor);
  if (!conn) return fail(NOT_CONNECTED);
  const reply = await list<{ id?: unknown; name?: unknown; course_code?: unknown }>(
    conn,
    "/courses?enrollment_type=teacher&state[]=available&state[]=unpublished&per_page=100",
  );
  if (!reply.ok) return reply;
  const courses = reply.data
    .map((c) => ({ id: canvasId(c.id), name: text(c.name), code: text(c.course_code) || null }))
    .filter((c) => CANVAS_ID.test(c.id) && c.name)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true, courses };
}

export async function listModules(
  instructor: Instructor,
  courseId: string,
): Promise<{ ok: true; modules: CanvasModule[] } | Fail> {
  if (!CANVAS_ID.test(courseId)) return fail("Choose a course.");
  const conn = await connectionFor(instructor);
  if (!conn) return fail(NOT_CONNECTED);
  const reply = await list<{ id?: unknown; name?: unknown }>(
    conn,
    `/courses/${courseId}/modules?per_page=100`,
  );
  if (!reply.ok) return reply;
  const modules = reply.data
    .map((m) => ({ id: canvasId(m.id), name: text(m.name) }))
    .filter((m) => CANVAS_ID.test(m.id) && m.name);
  return { ok: true, modules };
}

// ---------- What is being sent ----------

type Kind = "lesson" | "trail";
type Target = { title: string; link: string; points: number; rows: GradeRow[] };

/** The instructor's own published lesson or Trail, with its points and final scores. */
async function loadTarget(
  instructor: Instructor,
  kind: Kind,
  targetId: string,
  origin: string,
): Promise<Target | Fail> {
  if (kind === "lesson") {
    const lesson = await db.lesson.findFirst({
      where: { id: targetId, ownerId: instructor.id, archivedAt: null, kind: "VIDEO" },
      select: { status: true, shareSlug: true },
    });
    const book = lesson && (await getGradebook(instructor, targetId));
    if (!lesson || !book) return fail("This lesson no longer exists.");
    if (lesson.status !== "PUBLISHED")
      return fail("Publish the lesson first. Learners see only published lessons.");
    return {
      title: book.title,
      link: `${origin}/l/${lesson.shareSlug}`,
      points: book.maxScore,
      rows: book.learners.map((learner) => {
        const attempt = countedAttempt(learner);
        return {
          name: learner.name,
          email: learner.email,
          score: attempt.score,
          final: attempt.completed && attempt.ungraded === 0,
          shared: learner.signIns > 1,
        };
      }),
    };
  }
  const trail = await db.trail.findFirst({
    where: { id: targetId, ownerId: instructor.id },
    select: { status: true, shareSlug: true },
  });
  const grades = trail && (await getTrailGrades(instructor, targetId));
  if (!trail || !grades) return fail("This Trail no longer exists.");
  if (trail.status !== "PUBLISHED")
    return fail("Publish the Trail first. Learners see only published Trails.");
  return {
    title: grades.title,
    link: `${origin}/t/${trail.shareSlug}`,
    points: grades.maxScore,
    rows: grades.rows.map((row) => ({
      name: row.name,
      email: row.email,
      score: row.score,
      final: row.complete && row.ungraded === 0,
    })),
  };
}

/** A link Canvas returned, kept only when it points at the connected Canvas site. */
function canvasLink(value: unknown, conn: Conn): string | null {
  try {
    const url = new URL(text(value, 1000));
    return url.origin === conn.baseUrl ? url.toString() : null;
  } catch {
    return null;
  }
}

// ---------- Send to Canvas ----------

export type SendInput = {
  kind: Kind;
  targetId: string;
  courseId: string;
  /** Empty for no module */
  moduleId: string;
  /** true adds a gradebook column (a Canvas assignment with no submission) */
  graded: boolean;
  /** Publish the new Canvas items right away */
  publish: boolean;
};

export type SendResult = { ok: true; send: CanvasSend; warning: string | null } | Fail;

function toSend(row: { id: string; courseId: string; status: string; createdAt: Date; summary: unknown }) {
  const summary = parsePushSummary(row.summary);
  if (!summary) return null;
  return {
    id: row.id,
    courseId: row.courseId,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    ...summary,
  } satisfies CanvasSend;
}

export async function sendToCanvas(
  instructor: Instructor,
  input: SendInput,
  origin: string,
): Promise<SendResult> {
  if (!CANVAS_ID.test(input.courseId)) return fail("Choose a course.");
  if (input.moduleId && !CANVAS_ID.test(input.moduleId)) return fail("Choose a module, or no module.");
  const conn = await connectionFor(instructor);
  if (!conn) return fail(NOT_CONNECTED);
  const target = await loadTarget(instructor, input.kind, input.targetId, origin);
  if ("ok" in target) return target;
  if (input.graded && target.points <= 0) {
    return fail("This activity has no points. Send it as an ungraded activity.");
  }

  const course = await call<{ name?: unknown }>(conn, "GET", `/courses/${input.courseId}`);
  if (!course.ok) return course;
  let moduleName: string | null = null;
  if (input.moduleId) {
    const found = await call<{ name?: unknown }>(
      conn,
      "GET",
      `/courses/${input.courseId}/modules/${input.moduleId}`,
    );
    if (!found.ok) return found;
    moduleName = text(found.data?.name) || "Module";
  }

  const page = await call<{ url?: unknown; html_url?: unknown }>(
    conn,
    "POST",
    `/courses/${input.courseId}/pages`,
    {
      wiki_page: {
        title: target.title,
        body: embedCode(target.link, target.title),
        published: input.publish,
      },
    },
  );
  if (!page.ok) return page;
  const pageSlug = text(page.data?.url);
  const pageUrl = canvasLink(page.data?.html_url, conn);

  // From here on a page exists in Canvas. The record is written first, so a later failure or a
  // timeout still leaves the instructor a link to what was made.
  let summary: PushSummary = pushSummarySchema.parse({
    kind: input.kind,
    targetId: input.targetId,
    title: target.title.slice(0, 300),
    courseName: text(course.data?.name) || "Canvas course",
    moduleName: null,
    pageUrl,
    assignmentId: null,
    assignmentUrl: null,
    points: target.points,
    baseUrl: conn.baseUrl,
  });
  const row = await db.canvasPush.create({
    data: {
      userId: instructor.id,
      courseId: input.courseId,
      moduleId: input.moduleId || null,
      summary,
      status: input.graded || input.moduleId ? "partial" : "created",
    },
  });
  if (!input.graded && !input.moduleId) return { ok: true, send: toSend(row)!, warning: null };

  const warnings: string[] = [];
  if (input.graded) {
    const made = await call<{ id?: unknown; html_url?: unknown }>(
      conn,
      "POST",
      `/courses/${input.courseId}/assignments`,
      {
        assignment: {
          name: target.title,
          points_possible: target.points,
          submission_types: ["none"],
          published: input.publish,
          description: pageUrl
            ? `<p>Scores for this assignment come from the Switchback activity on <a href="${escapeAttr(pageUrl)}">this page</a>.</p>`
            : "<p>Scores for this assignment come from a Switchback activity.</p>",
        },
      },
    );
    if (made.ok && CANVAS_ID.test(canvasId(made.data?.id))) {
      summary = {
        ...summary,
        assignmentId: canvasId(made.data.id),
        assignmentUrl: canvasLink(made.data.html_url, conn),
      };
    } else {
      warnings.push(
        `Canvas created the page and refused the gradebook column. ${made.ok ? "" : made.error} Delete the page in Canvas and send again, or use the page as an ungraded activity.`,
      );
    }
  }
  if (input.moduleId) {
    const item = pageSlug
      ? await call(conn, "POST", `/courses/${input.courseId}/modules/${input.moduleId}/items`, {
          module_item: { type: "Page", page_url: pageSlug, title: target.title },
        })
      : fail("");
    if (item.ok) summary = { ...summary, moduleName };
    else {
      warnings.push(
        "Canvas created the page and did not add the page to the module. Add the page to the module in Canvas.",
      );
    }
  }

  const saved = await db.canvasPush.update({
    where: { id: row.id },
    data: { summary: pushSummarySchema.parse(summary), status: warnings.length > 0 ? "partial" : "created" },
  });
  return { ok: true, send: toSend(saved)!, warning: warnings.join(" ") || null };
}

/** Earlier sends of one lesson or Trail, newest first. */
export async function listSends(instructor: Instructor, kind: Kind, targetId: string): Promise<CanvasSend[]> {
  const rows = await db.canvasPush.findMany({
    where: { userId: instructor.id, summary: { path: ["targetId"], equals: targetId } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return rows
    .map(toSend)
    .filter((send): send is CanvasSend => send !== null && send.kind === kind && send.targetId === targetId);
}

/** Removes Switchback's record of a send. Nothing changes in Canvas. */
export async function forgetSend(instructor: Instructor, sendId: string): Promise<{ ok: true }> {
  await db.canvasPush.deleteMany({ where: { id: sendId, userId: instructor.id } });
  return { ok: true };
}

// ---------- Send grades ----------

export type GradesResult =
  | {
      ok: true;
      sent: number;
      waiting: number;
      unmatched: { name: string; email: string | null }[];
      /** Emails used by more than one sign-in. Nothing was sent for them. */
      review: { name: string; email: string | null }[];
      /** true once Canvas confirmed the scores are recorded. false while Canvas still works. */
      confirmed: boolean;
      send: CanvasSend;
    }
  | Fail;

/**
 * Pushes final scores into the gradebook column created by a send. Learners are matched to
 * Canvas students by email. Unfinished work and work waiting on a manual grade are left alone,
 * so a push never writes a partial score.
 */
export async function sendGrades(instructor: Instructor, sendId: string): Promise<GradesResult> {
  const row = await db.canvasPush.findFirst({ where: { id: sendId, userId: instructor.id } });
  const summary = row && parsePushSummary(row.summary);
  if (!row || !summary) return fail("This Canvas record no longer exists.");
  if (!summary.assignmentId || !CANVAS_ID.test(row.courseId)) {
    return fail("This send has no gradebook column in Canvas.");
  }
  const conn = await connectionFor(instructor);
  if (!conn) return fail(NOT_CONNECTED);
  if (summary.baseUrl && summary.baseUrl !== conn.baseUrl) {
    return fail(
      `This gradebook column lives on ${summary.baseUrl.replace(/^https?:\/\//, "")}. Connect that Canvas site to send grades.`,
    );
  }
  const target = await loadTarget(instructor, summary.kind, summary.targetId, "");
  if ("ok" in target) return target;
  const base = `/courses/${row.courseId}`;

  // Keep the column's points in step with the activity.
  if (target.points !== summary.points && target.points > 0) {
    const updated = await call(conn, "PUT", `${base}/assignments/${summary.assignmentId}`, {
      assignment: { points_possible: target.points },
    });
    if (!updated.ok) return updated;
  }

  const roster = await list<{ id?: unknown; name?: unknown; email?: unknown; login_id?: unknown }>(
    conn,
    `${base}/users?enrollment_type[]=student&include[]=email&per_page=100`,
  );
  if (!roster.ok) return roster;
  const students: CanvasStudent[] = roster.data
    .map((s) => ({
      id: canvasId(s.id),
      name: text(s.name),
      email: text(s.email) || null,
      loginId: text(s.login_id) || null,
    }))
    .filter((s) => CANVAS_ID.test(s.id));
  const plan = planGrades(target.rows, students);

  let confirmed = true;
  if (plan.grades.length > 0) {
    const grade_data: Record<string, { posted_grade: string }> = {};
    for (const grade of plan.grades) grade_data[grade.userId] = { posted_grade: String(grade.score) };
    const pushed = await call<{ id?: unknown; workflow_state?: unknown }>(
      conn,
      "POST",
      `${base}/assignments/${summary.assignmentId}/submissions/update_grades`,
      { grade_data },
    );
    if (!pushed.ok) {
      return fail(
        `${pushed.error} Canvas accepts grades only for a published assignment. Publish the assignment in Canvas if it is still a draft.`,
      );
    }
    // Canvas records the scores in a background job. Watch the job for a few seconds.
    let state = text(pushed.data?.workflow_state);
    const jobId = canvasId(pushed.data?.id);
    for (
      let tries = 0;
      tries < 4 && CANVAS_ID.test(jobId) && state !== "completed" && state !== "failed";
      tries += 1
    ) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const job = await call<{ workflow_state?: unknown }>(conn, "GET", `/progress/${jobId}`);
      if (!job.ok) break;
      state = text(job.data?.workflow_state);
    }
    if (state === "failed") {
      return fail(
        "Canvas did not record the scores. Check that the assignment is published, then try again.",
      );
    }
    confirmed = state === "completed";
  }

  const next: PushSummary = {
    ...summary,
    points: target.points > 0 ? target.points : summary.points,
    gradesSentAt: new Date().toISOString(),
    gradesSentCount: plan.grades.length,
  };
  const saved = await db.canvasPush.update({
    where: { id: row.id },
    data: { summary: pushSummarySchema.parse(next) },
  });
  return {
    ok: true,
    sent: plan.grades.length,
    waiting: plan.waiting,
    unmatched: plan.unmatched.slice(0, 200),
    review: plan.review.slice(0, 200),
    confirmed,
    send: toSend(saved)!,
  };
}
