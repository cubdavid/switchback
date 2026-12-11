import "server-only";
import { randomBytes } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { Prisma } from "@prisma/client";
import {
  draftOptionsSchema,
  draftPrompt,
  extractJson,
  MAX_ANSWER_CHARS,
  MAX_STORED_DRAFTS,
  parseDrafts,
  parseStoredDrafts,
  promptText,
  storedDraftsSchema,
  toInteractionDraft,
  type DraftClip,
  type DraftOptions,
  type DraftPrompt,
  type StoredDraft,
} from "@/lib/ai/drafts";
import { cuesSchema } from "@/lib/captions";
import { db } from "@/lib/db";
import type { LessonResult } from "@/lib/editor/types";
import { htmlToText } from "@/lib/html-text";
import { saveInteraction, type Instructor } from "@/server/editor";

// Server side of AI question drafts. Two ways in: the instructor pastes an answer from their own
// Claude chat (free), or the site calls the Claude API when ANTHROPIC_API_KEY is set. Drafts wait
// on the lesson until the instructor adds or discards each one. Learner pages never read them.
//
// Only the lesson title and its captions leave the site. No learner data is ever sent.

/** The model for the one-click path. */
export const AI_MODEL = "claude-opus-5-5";
const ANTHROPIC_ORIGIN = "https://api.anthropic.com";

export type DraftsResult =
  { ok: true; drafts: StoredDraft[]; added: number; dropped: string[] } | { ok: false; error: string };
type Fail = { ok: false; error: string };
const fail = (error: string): Fail => ({ ok: false, error });
const GONE = "This lesson no longer exists.";

const testRun = () => process.env.E2E_TEST_HOOKS === "1" && !process.env.VERCEL;

export function aiConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export function dailyLimit(): number {
  const n = Number.parseInt(process.env.AI_DRAFTS_DAILY_LIMIT ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 500) : 20;
}

async function loadLesson(instructor: Instructor, lessonId: string) {
  return db.lesson.findFirst({
    where: { id: lessonId, ownerId: instructor.id, archivedAt: null, kind: "VIDEO" },
    select: {
      id: true,
      title: true,
      aiDrafts: true,
      clips: {
        orderBy: { position: "asc" },
        select: {
          id: true,
          position: true,
          startSec: true,
          endSec: true,
          durationSec: true,
          captionTracks: { orderBy: { id: "asc" }, take: 1, select: { cues: true } },
        },
      },
      interactions: {
        where: { archivedAt: null },
        orderBy: { timeSec: "asc" },
        select: { clipId: true, timeSec: true, prompt: true },
      },
    },
  });
}
type Loaded = NonNullable<Awaited<ReturnType<typeof loadLesson>>>;

function draftClips(lesson: Loaded): DraftClip[] {
  return lesson.clips.map((c) => {
    const cues = cuesSchema.safeParse(c.captionTracks[0]?.cues ?? []);
    return {
      id: c.id,
      position: c.position,
      startSec: c.startSec,
      endSec: c.endSec,
      durationSec: c.durationSec,
      cues: cues.success ? cues.data : [],
    };
  });
}

function buildPrompt(lesson: Loaded, options: DraftOptions) {
  return draftPrompt({
    title: lesson.title,
    clips: draftClips(lesson),
    options,
    existing: lesson.interactions
      .filter((i) => i.clipId)
      .map((i) => ({ clipId: i.clipId as string, timeSec: i.timeSec, prompt: htmlToText(i.prompt) })),
  });
}

function readOptions(raw: unknown): DraftOptions | null {
  const parsed = draftOptionsSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
const BAD_OPTIONS = "Pick 1 to 12 questions and at least one question type.";

async function store(lessonId: string, drafts: StoredDraft[]): Promise<void> {
  const checked = storedDraftsSchema.parse(drafts);
  await db.lesson.update({
    where: { id: lessonId },
    data: { aiDrafts: checked.length ? (checked as Prisma.InputJsonValue) : Prisma.JsonNull },
  });
}

const newId = () => randomBytes(9).toString("base64url");

/** Drafts waiting for review on a lesson the instructor owns. */
export async function listDrafts(instructor: Instructor, lessonId: string): Promise<StoredDraft[]> {
  const lesson = await db.lesson.findFirst({
    where: { id: lessonId, ownerId: instructor.id, archivedAt: null },
    select: { aiDrafts: true },
  });
  return parseStoredDrafts(lesson?.aiDrafts);
}

/** The prompt to paste into a chat. */
export async function getPrompt(
  instructor: Instructor,
  lessonId: string,
  rawOptions: unknown,
): Promise<{ ok: true; prompt: string } | Fail> {
  const options = readOptions(rawOptions);
  if (!options) return fail(BAD_OPTIONS);
  const lesson = await loadLesson(instructor, lessonId);
  if (!lesson) return fail(GONE);
  const prompt = buildPrompt(lesson, options);
  return prompt.ok ? { ok: true, prompt: promptText(prompt.data) } : prompt;
}

async function addDrafts(
  lesson: Loaded,
  answer: string,
  options: DraftOptions,
  source: StoredDraft["source"],
): Promise<DraftsResult> {
  const current = parseStoredDrafts(lesson.aiDrafts);
  const room = MAX_STORED_DRAFTS - current.length;
  if (room <= 0) {
    return fail(`The review list is full (${MAX_STORED_DRAFTS} drafts). Add or discard some first.`);
  }
  const parsed = parseDrafts(answer, {
    clips: draftClips(lesson),
    allowed: options.types,
    source,
    newId,
    limit: room,
  });
  if (!parsed.ok) return parsed;
  const drafts = [...current, ...parsed.data.drafts];
  await store(lesson.id, drafts);
  return { ok: true, drafts, added: parsed.data.drafts.length, dropped: parsed.data.dropped };
}

/** The free path: the instructor pastes the answer from their own chat. */
export async function importDrafts(
  instructor: Instructor,
  lessonId: string,
  rawOptions: unknown,
  answer: string,
): Promise<DraftsResult> {
  const options = readOptions(rawOptions);
  if (!options) return fail(BAD_OPTIONS);
  if (answer.length > MAX_ANSWER_CHARS) return fail("That answer is too long to read.");
  const lesson = await loadLesson(instructor, lessonId);
  if (!lesson) return fail(GONE);
  return addDrafts(lesson, answer, options, "paste");
}

// ---------- The one-click path ----------

function client(): Anthropic {
  // The key goes to Anthropic only. A stand-in server is allowed in automated tests alone.
  const raw = testRun() ? (process.env.AI_TEST_BASE_URL ?? "") : "";
  const testUrl = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(raw) ? raw : undefined;
  return new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
    baseURL: testUrl || ANTHROPIC_ORIGIN,
    // One try that fits inside the page's 300 second limit.
    timeout: 240_000,
    maxRetries: 0,
    // Never "debug": that level prints request bodies, which hold the transcript.
    logLevel: "warn",
  });
}

async function askClaude(prompt: DraftPrompt) {
  return client().beta.messages.create({
    model: AI_MODEL,
    max_tokens: 16000,
    system: prompt.system,
    messages: [{ role: "user", content: prompt.user }],
    output_config: { effort: "medium" },
    // When a safety filter stops the model, Anthropic retries on its default stand-in model.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  });
}

function apiError(error: unknown): string {
  // Status only. Never log the request: it carries the transcript.
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return "Anthropic refused the API key. Check ANTHROPIC_API_KEY in the site settings.";
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "Anthropic is rate limiting this key right now. Wait a minute and try again.";
  }
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return "Claude took too long to answer. Try a smaller request, or use the copy and paste path.";
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return "Switchback could not reach Anthropic. Try again in a moment.";
  }
  if (error instanceof Anthropic.APIError) {
    const status = error.status ?? 0;
    if (status === 400 && /credit|billing/i.test(error.message)) {
      return "The Anthropic account is out of credit. Add credit, or use the copy and paste path.";
    }
    if (status >= 500) return "Anthropic had a problem on its side. Try again in a moment.";
    return `Anthropic turned the request down (status ${status}). Use the copy and paste path for now.`;
  }
  return "The request to Claude failed. Try again, or use the copy and paste path.";
}

/**
 * One counted call to Claude for an instructor: checks the daily limit, records token use and
 * returns the text. Shared by question drafts and the class notes report.
 */
export async function runClaude(
  instructor: Instructor,
  lessonId: string,
  prompt: DraftPrompt,
): Promise<{ ok: true; text: string; stop: string | null } | Fail> {
  if (!aiConfigured()) return fail("One-click AI is off. No API key is set for this site.");
  const limit = dailyLimit();
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  // Counted before the call and under a per-instructor lock, so parallel requests cannot slip
  // past the limit.
  const run = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${instructor.id}))`;
    const used = await tx.aiDraftRun.count({ where: { userId: instructor.id, createdAt: { gte: since } } });
    if (used >= limit) return null;
    return tx.aiDraftRun.create({
      data: { userId: instructor.id, lessonId: lessonId },
      select: { id: true },
    });
  });
  if (!run) {
    return fail(
      `You reached the limit of ${limit} one-click AI runs in 24 hours. The copy and paste path still works.`,
    );
  }

  let message: Awaited<ReturnType<typeof askClaude>>;
  try {
    message = await askClaude(prompt);
  } catch (error) {
    // A call that failed outright is not billed, so it does not count toward the limit.
    // A timeout stays counted: Claude might have done the work.
    if (!(error instanceof Anthropic.APIConnectionTimeoutError)) {
      await db.aiDraftRun.delete({ where: { id: run.id } }).catch(() => undefined);
    }
    return fail(apiError(error));
  }
  await db.aiDraftRun.update({
    where: { id: run.id },
    data: { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens },
  });

  if (message.stop_reason === "refusal") {
    return fail("Claude declined this request. Try the copy and paste path.");
  }
  const answer = message.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");
  return { ok: true, text: answer, stop: message.stop_reason };
}

export async function generateDrafts(
  instructor: Instructor,
  lessonId: string,
  rawOptions: unknown,
): Promise<DraftsResult> {
  if (!aiConfigured()) return fail("One-click drafting is off. No API key is set for this site.");
  const options = readOptions(rawOptions);
  if (!options) return fail(BAD_OPTIONS);
  const lesson = await loadLesson(instructor, lessonId);
  if (!lesson) return fail(GONE);
  if (parseStoredDrafts(lesson.aiDrafts).length >= MAX_STORED_DRAFTS) {
    return fail(`The review list is full (${MAX_STORED_DRAFTS} drafts). Add or discard some first.`);
  }
  const prompt = buildPrompt(lesson, options);
  if (!prompt.ok) return prompt;

  const asked = await runClaude(instructor, lesson.id, prompt.data);
  if (!asked.ok) return asked;
  const { text: answer, stop } = asked;
  if (extractJson(answer) === undefined) {
    return fail(
      stop === "max_tokens"
        ? "The answer was cut off. Ask for fewer questions and try again."
        : "Claude's answer was not in the expected format. Try again, or use the copy and paste path.",
    );
  }
  // Reload: the instructor might have added or discarded drafts while Claude was writing.
  const latest = await loadLesson(instructor, lessonId);
  if (!latest) return fail(GONE);
  return addDrafts(latest, answer, options, "api");
}

// ---------- Review ----------

/** Adds one draft to the timeline through the same checks as a question typed in the editor. */
export async function acceptDraft(
  instructor: Instructor,
  lessonId: string,
  draftId: string,
  appHost: string | null,
): Promise<(LessonResult & { savedId?: string; drafts?: StoredDraft[] }) | Fail> {
  const drafts = await listDrafts(instructor, lessonId);
  const draft = drafts.find((d) => d.id === draftId);
  if (!draft) return fail("That draft is no longer in the list.");
  const saved = await saveInteraction(instructor, lessonId, toInteractionDraft(draft), appHost);
  if (!saved.ok) return saved;
  const rest = (await listDrafts(instructor, lessonId)).filter((d) => d.id !== draftId);
  await store(lessonId, rest);
  return { ...saved, drafts: rest };
}

/** Discards one draft, or every draft when no ID is given. */
export async function discardDrafts(
  instructor: Instructor,
  lessonId: string,
  draftId: string | null,
): Promise<{ ok: true; drafts: StoredDraft[] } | Fail> {
  const lesson = await db.lesson.findFirst({
    where: { id: lessonId, ownerId: instructor.id, archivedAt: null },
    select: { id: true, aiDrafts: true },
  });
  if (!lesson) return fail(GONE);
  const rest = draftId ? parseStoredDrafts(lesson.aiDrafts).filter((d) => d.id !== draftId) : [];
  await store(lesson.id, rest);
  return { ok: true, drafts: rest };
}
