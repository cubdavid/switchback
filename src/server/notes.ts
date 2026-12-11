import "server-only";
import type { Prisma } from "@prisma/client";
import { transcriptLines, MAX_TRANSCRIPT_CHARS } from "@/lib/ai/drafts";
import { cuesSchema } from "@/lib/captions";
import { db } from "@/lib/db";
import { parseLessonSettings } from "@/lib/lesson/settings";
import {
  confusionSpots,
  displayName,
  groupNameSchema,
  MAX_GROUPS,
  MAX_NOTES_PER_LEARNER,
  MAX_NOTES_PER_LESSON,
  noteBodySchema,
  noteKindSchema,
  notesScored,
  participationScore,
  POST_GAP_SEC,
  reportPrompt,
  targetText,
  type ConfusionSpot,
  type NoteKind,
  type NoteView,
  type ReportNote,
} from "@/lib/notes/notes";
import { runClaude } from "@/server/ai-drafts";
import type { Instructor } from "@/server/editor";
import { recompute } from "@/server/gradebook";
import { participationCounts } from "@/server/notes-score";

// Server side of class notes. Learner functions take a lesson the visitor may open and the
// signed-in learner. Instructor functions check that the instructor owns the lesson. Classmates
// never receive another learner's full name, email or ID.

type Fail = { ok: false; error: string };
const fail = (error: string): Fail => ({ ok: false, error });
const OFF = "Class notes are turned off for this lesson.";
const GONE = "This lesson no longer exists.";

type NotesLesson = {
  id: string;
  kind: "VIDEO" | "QUESTIONS";
  settings: unknown;
  clips: {
    id: string;
    position: number;
    startSec: number;
    endSec: number | null;
    durationSec: number | null;
  }[];
};
type Learner = { id: string; name: string; isPreview?: boolean };

export type NotesState = {
  /** The learner's own display name */
  me: string;
  groups: { id: string; name: string }[];
  myGroupId: string | null;
  /** Groups exist and the learner has not picked one yet */
  needsGroup: boolean;
  notes: NoteView[];
  /** Display names in view, for the mention picker */
  people: string[];
  /** Participation points, or null when notes carry none */
  progress: {
    notes: number;
    replies: number;
    score: number;
    maxScore: number;
    met: boolean;
    target: string;
  } | null;
};

const noteSelect = {
  id: true,
  clipId: true,
  timeSec: true,
  kind: true,
  body: true,
  learnerId: true,
  instructorId: true,
  parentId: true,
  reply: true,
  groupId: true,
  hidden: true,
  createdAt: true,
  learner: { select: { name: true } },
  votes: { select: { learnerId: true, learner: { select: { isPreview: true } } } },
} as const;

function enabled(lesson: NotesLesson): boolean {
  return lesson.kind === "VIDEO" && parseLessonSettings(lesson.settings).notesEnabled;
}

async function membership(lessonId: string, learnerId: string) {
  const [groups, member] = await Promise.all([
    db.group.findMany({
      where: { lessonId },
      orderBy: [{ position: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
    db.groupMember.findUnique({
      where: { lessonId_learnerId: { lessonId, learnerId } },
      select: { groupId: true },
    }),
  ]);
  const myGroupId = groups.some((g) => g.id === member?.groupId) ? (member?.groupId ?? null) : null;
  return { groups, myGroupId, needsGroup: groups.length > 0 && !myGroupId };
}

/**
 * The notes one learner may see: visible ones, from everyone or from the learner's own group.
 * Notes from an instructor preview stay out of real learners' view.
 */
function visibleWhere(
  lessonId: string,
  learner: Learner,
  groups: { id: string }[],
  myGroupId: string | null,
): Prisma.AnnotationWhereInput {
  return {
    lessonId,
    hidden: false,
    AND: [
      groups.length > 0 ? { OR: [{ groupId: null }, { groupId: myGroupId }] } : {},
      learner.isPreview ? {} : { OR: [{ learnerId: null }, { learner: { isPreview: false } }] },
    ],
  };
}

/** Everything the notes panel shows one learner. */
export async function notesState(lesson: NotesLesson, learner: Learner): Promise<NotesState | null> {
  if (!enabled(lesson)) return null;
  const settings = parseLessonSettings(lesson.settings);
  const { groups, myGroupId, needsGroup } = await membership(lesson.id, learner.id);
  const rows = needsGroup
    ? []
    : await db.annotation.findMany({
        where: visibleWhere(lesson.id, learner, groups, myGroupId),
        orderBy: { createdAt: "asc" },
        take: MAX_NOTES_PER_LESSON,
        select: noteSelect,
      });
  const position = new Map(lesson.clips.map((c) => [c.id, c.position]));
  // Upvotes from an instructor preview stay out of real learners' counts.
  const votesOf = (row: (typeof rows)[number]) =>
    learner.isPreview ? row.votes : row.votes.filter((v) => !v.learner.isPreview);
  const view = (row: (typeof rows)[number]): NoteView => ({
    id: row.id,
    clipPosition: position.get(row.clipId) ?? 0,
    timeSec: row.timeSec,
    kind: row.kind,
    body: row.body,
    author: row.instructorId || !row.learner ? "Instructor" : displayName(row.learner.name),
    isInstructor: !row.learnerId,
    mine: row.learnerId === learner.id,
    votes: votesOf(row).length,
    voted: row.votes.some((v) => v.learnerId === learner.id),
    createdAt: row.createdAt.toISOString(),
    replies: [],
  });
  const byId = new Map<string, NoteView>();
  const top: NoteView[] = [];
  for (const row of rows) {
    if (row.reply) continue;
    const note = view(row);
    byId.set(row.id, note);
    top.push(note);
  }
  for (const row of rows) {
    if (!row.reply || !row.parentId) continue;
    const parent = byId.get(row.parentId);
    // A reply whose first note was removed or hidden is not shown.
    if (parent) parent.replies.push(view(row));
  }
  top.sort(
    (a, b) =>
      a.clipPosition - b.clipPosition || a.timeSec - b.timeSec || a.createdAt.localeCompare(b.createdAt),
  );

  const me = displayName(learner.name);
  const people = [
    ...new Set(
      rows.filter((r) => r.learner && r.learnerId !== learner.id).map((r) => displayName(r.learner!.name)),
    ),
  ].sort((a, b) => a.localeCompare(b));

  let progress: NotesState["progress"] = null;
  if (notesScored(settings)) {
    const counts = (await participationCounts(lesson.id, [learner.id])).get(learner.id);
    progress = {
      notes: counts?.notes ?? 0,
      replies: counts?.replies ?? 0,
      ...participationScore(settings, counts),
      target: targetText(settings),
    };
  }
  return { me, groups, myGroupId, needsGroup, notes: top, people, progress };
}

export type NotesResult = { ok: true; state: NotesState } | Fail;

async function done(lesson: NotesLesson, learner: Learner): Promise<NotesResult> {
  const state = await notesState(lesson, learner);
  return state ? { ok: true, state } : fail(OFF);
}

export async function chooseGroup(
  lesson: NotesLesson,
  learner: Learner,
  groupId: string,
): Promise<NotesResult> {
  if (!enabled(lesson)) return fail(OFF);
  const group = await db.group.findFirst({
    where: { id: groupId, lessonId: lesson.id },
    select: { id: true },
  });
  if (!group) return fail("That group no longer exists. Pick another.");
  const existing = await db.groupMember.findUnique({
    where: { lessonId_learnerId: { lessonId: lesson.id, learnerId: learner.id } },
    select: { groupId: true },
  });
  // A learner picks once. Only the instructor moves someone afterward.
  if (existing) return fail("You are already in a group. Ask your instructor to move you.");
  // A double click lands on the same row. The first one wins.
  await db.groupMember.createMany({
    data: [{ lessonId: lesson.id, learnerId: learner.id, groupId: group.id }],
    skipDuplicates: true,
  });
  return done(lesson, learner);
}

export async function postNote(
  lesson: NotesLesson,
  learner: Learner,
  input: { clipPosition: number; timeSec: number; kind: string; body: string; parentId?: string | null },
): Promise<NotesResult> {
  if (!enabled(lesson)) return fail(OFF);
  const body = noteBodySchema.safeParse(input.body);
  if (!body.success) return fail(body.error.issues[0]?.message ?? "Write something first.");
  const kind = noteKindSchema.safeParse(input.kind);
  const { groups, myGroupId, needsGroup } = await membership(lesson.id, learner.id);
  if (needsGroup) return fail("Pick your group first.");

  let data: Prisma.AnnotationUncheckedCreateInput;
  if (input.parentId) {
    const parent = await db.annotation.findFirst({
      where: {
        ...visibleWhere(lesson.id, learner, groups, myGroupId),
        id: String(input.parentId),
        reply: false,
      },
      select: { id: true, clipId: true, timeSec: true, groupId: true },
    });
    if (!parent) return fail("That note is no longer here.");
    data = {
      lessonId: lesson.id,
      clipId: parent.clipId,
      timeSec: parent.timeSec,
      kind: "NOTE",
      body: body.data,
      learnerId: learner.id,
      parentId: parent.id,
      reply: true,
      groupId: parent.groupId,
    };
  } else {
    const clip = lesson.clips.find((c) => c.position === input.clipPosition);
    if (!clip) return fail("This video part is no longer in the lesson.");
    const end = clip.endSec ?? clip.durationSec ?? Number.POSITIVE_INFINITY;
    const raw = Number.isFinite(input.timeSec) ? input.timeSec : clip.startSec;
    data = {
      lessonId: lesson.id,
      clipId: clip.id,
      timeSec: Math.round(Math.min(Math.max(raw, clip.startSec), end) * 10) / 10,
      kind: kind.success ? kind.data : "NOTE",
      body: body.data,
      learnerId: learner.id,
      groupId: groups.length > 0 ? myGroupId : null,
    };
  }

  // The limits are checked and the note is saved under one lock per learner, so parallel
  // requests cannot slip past them.
  const refused = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`note:${learner.id}`}))`;
    const [mine, total, last] = await Promise.all([
      tx.annotation.count({ where: { lessonId: lesson.id, learnerId: learner.id } }),
      tx.annotation.count({ where: { lessonId: lesson.id } }),
      tx.annotation.findFirst({
        where: { learnerId: learner.id },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      }),
    ]);
    if (mine >= MAX_NOTES_PER_LEARNER) return "You reached the limit of notes for this lesson.";
    if (total >= MAX_NOTES_PER_LESSON) return "This lesson reached its limit of notes.";
    if (last && Date.now() - last.createdAt.getTime() < POST_GAP_SEC * 1000) {
      return "Wait a few seconds before you post again.";
    }
    await tx.annotation.create({ data });
    return null;
  });
  return refused ? fail(refused) : done(lesson, learner);
}

/** A note the learner is allowed to see. */
async function visibleNote(lesson: NotesLesson, learner: Learner, noteId: string) {
  const { groups, myGroupId, needsGroup } = await membership(lesson.id, learner.id);
  if (needsGroup) return null;
  return db.annotation.findFirst({
    where: { ...visibleWhere(lesson.id, learner, groups, myGroupId), id: noteId },
    select: { id: true, learnerId: true, groupId: true },
  });
}

export async function voteNote(
  lesson: NotesLesson,
  learner: Learner,
  noteId: string,
  on: boolean,
): Promise<NotesResult> {
  if (!enabled(lesson)) return fail(OFF);
  const note = await visibleNote(lesson, learner, noteId);
  if (!note) return fail("That note is no longer here.");
  if (note.learnerId === learner.id) return fail("You wrote this note.");
  const key = { annotationId_learnerId: { annotationId: note.id, learnerId: learner.id } };
  if (on) await db.annotationVote.upsert({ where: key, create: key.annotationId_learnerId, update: {} });
  else await db.annotationVote.deleteMany({ where: key.annotationId_learnerId });
  return done(lesson, learner);
}

/**
 * Learners delete their own posts. A note that classmates or the instructor replied to stays: the
 * replies are their work and count toward their points. The instructor is able to remove it.
 */
export async function deleteOwnNote(
  lesson: NotesLesson,
  learner: Learner,
  noteId: string,
): Promise<NotesResult> {
  if (!enabled(lesson)) return fail(OFF);
  const note = await db.annotation.findFirst({
    where: { id: noteId, lessonId: lesson.id, learnerId: learner.id },
    select: { id: true, reply: true },
  });
  if (!note) return done(lesson, learner);
  if (!note.reply) {
    const others = await db.annotation.count({
      where: { parentId: note.id, NOT: { learnerId: learner.id } },
    });
    if (others > 0) {
      return fail("Others replied to this note, so it stays. Ask your instructor to remove it.");
    }
  }
  await db.$transaction([
    db.annotation.deleteMany({ where: { parentId: note.id, learnerId: learner.id } }),
    db.annotation.deleteMany({ where: { id: note.id, learnerId: learner.id } }),
  ]);
  return done(lesson, learner);
}

// ---------- Instructor ----------

export type ModNote = {
  id: string;
  clipPosition: number;
  timeSec: number;
  kind: NoteKind;
  body: string;
  /** Full name: the instructor sees who wrote what */
  author: string;
  isInstructor: boolean;
  hidden: boolean;
  votes: number;
  groupName: string | null;
  /** A reply whose first note is gone (its author's record was deleted) */
  orphan: boolean;
  createdAt: string;
  replies: ModNote[];
};

export type ModData = {
  enabled: boolean;
  scored: boolean;
  target: string;
  points: number;
  notes: ModNote[];
  groups: { id: string; name: string; members: number; notes: number }[];
  /** Learners who started the lesson or posted, with their group */
  roster: {
    learnerId: string;
    name: string;
    groupId: string | null;
    notes: number;
    replies: number;
    met: boolean;
  }[];
  spots: ConfusionSpot[];
  counts: { notes: number; questions: number; learners: number };
};

async function ownedLesson(instructor: Instructor, lessonId: string) {
  return db.lesson.findFirst({
    where: { id: lessonId, ownerId: instructor.id, archivedAt: null, kind: "VIDEO" },
    select: {
      id: true,
      title: true,
      kind: true,
      settings: true,
      clips: {
        orderBy: { position: "asc" },
        select: { id: true, position: true, startSec: true, endSec: true, durationSec: true },
      },
    },
  });
}

async function reportNotes(lessonId: string, position: Map<string, number>): Promise<ReportNote[]> {
  const rows = await db.annotation.findMany({
    where: {
      lessonId,
      hidden: false,
      AND: [
        { OR: [{ learnerId: null }, { learner: { isPreview: false } }] },
        // Replies under a hidden note stay out, like the note itself.
        { OR: [{ parentId: null }, { parent: { hidden: false } }] },
      ],
    },
    select: {
      id: true,
      clipId: true,
      timeSec: true,
      kind: true,
      body: true,
      learnerId: true,
      _count: {
        select: {
          votes: { where: { learner: { isPreview: false } } },
          replies: { where: { hidden: false } },
        },
      },
    },
  });
  return rows.map((r) => ({
    clipPosition: position.get(r.clipId) ?? 0,
    timeSec: r.timeSec,
    kind: r.kind,
    body: r.body,
    votes: r._count.votes,
    replyCount: r._count.replies,
    isInstructor: !r.learnerId,
  }));
}

export async function moderationData(instructor: Instructor, lessonId: string): Promise<ModData | null> {
  const lesson = await ownedLesson(instructor, lessonId);
  if (!lesson) return null;
  const settings = parseLessonSettings(lesson.settings);
  const position = new Map(lesson.clips.map((c) => [c.id, c.position]));
  const [rows, groups, members, starters, counts] = await Promise.all([
    db.annotation.findMany({
      where: { lessonId },
      orderBy: { createdAt: "asc" },
      select: { ...noteSelect, group: { select: { name: true } } },
    }),
    db.group.findMany({
      where: { lessonId },
      orderBy: [{ position: "asc" }, { name: "asc" }],
      select: { id: true, name: true, _count: { select: { members: true, annotations: true } } },
    }),
    db.groupMember.findMany({ where: { lessonId }, select: { learnerId: true, groupId: true } }),
    db.learner.findMany({
      where: {
        isPreview: false,
        OR: [{ attempts: { some: { lessonId } } }, { annotations: { some: { lessonId } } }],
      },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    participationCounts(lessonId),
  ]);
  const mod = (row: (typeof rows)[number]): ModNote => ({
    id: row.id,
    clipPosition: position.get(row.clipId) ?? 0,
    timeSec: row.timeSec,
    kind: row.kind,
    body: row.body,
    author: row.learner?.name ?? "You (instructor)",
    isInstructor: !row.learnerId,
    hidden: row.hidden,
    votes: row.votes.length,
    groupName: row.group?.name ?? null,
    orphan: row.reply && !row.parentId,
    createdAt: row.createdAt.toISOString(),
    replies: [],
  });
  const byId = new Map<string, ModNote>();
  const top: ModNote[] = [];
  for (const row of rows) {
    if (row.parentId && rows.some((r) => r.id === row.parentId)) continue;
    const note = mod(row);
    byId.set(row.id, note);
    top.push(note);
  }
  for (const row of rows) {
    const parent = row.parentId ? byId.get(row.parentId) : undefined;
    if (parent) parent.replies.push(mod(row));
  }
  top.sort(
    (a, b) =>
      a.clipPosition - b.clipPosition || a.timeSec - b.timeSec || a.createdAt.localeCompare(b.createdAt),
  );
  const groupOf = new Map(members.map((m) => [m.learnerId, m.groupId]));
  const visible = rows.filter((r) => !r.hidden && r.learnerId);
  return {
    enabled: settings.notesEnabled,
    scored: notesScored(settings),
    target: targetText(settings),
    points: settings.notesPoints,
    notes: top,
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name,
      members: g._count.members,
      notes: g._count.annotations,
    })),
    roster: starters.map((l) => {
      const c = counts.get(l.id);
      return {
        learnerId: l.id,
        name: l.name,
        groupId: groupOf.get(l.id) ?? null,
        notes: c?.notes ?? 0,
        replies: c?.replies ?? 0,
        met: participationScore(settings, c).met,
      };
    }),
    spots: confusionSpots(await reportNotes(lessonId, position)),
    counts: {
      notes: visible.length,
      questions: visible.filter((r) => r.kind === "QUESTION" && !r.reply).length,
      learners: new Set(visible.map((r) => r.learnerId)).size,
    },
  };
}

/** `changedLearnerIds`: learners whose points this change touched */
export type ModResult = { ok: true; data: ModData; changedLearnerIds?: string[] } | Fail;

async function fresh(
  instructor: Instructor,
  lessonId: string,
  changedLearnerIds?: string[],
): Promise<ModResult> {
  const data = await moderationData(instructor, lessonId);
  return data ? { ok: true, data, changedLearnerIds } : fail(GONE);
}

/** The author of a note and the authors of its replies: a hide or a removal changes all their counts. */
async function threadAuthors(note: { id: string; learnerId: string | null }): Promise<string[]> {
  const replies = await db.annotation.findMany({
    where: { parentId: note.id, learnerId: { not: null } },
    select: { learnerId: true },
    distinct: ["learnerId"],
  });
  return [...new Set([note.learnerId, ...replies.map((r) => r.learnerId)])].filter(
    (id): id is string => typeof id === "string",
  );
}

async function ownedNote(instructor: Instructor, lessonId: string, noteId: string) {
  return db.annotation.findFirst({
    where: { id: noteId, lessonId, lesson: { ownerId: instructor.id, archivedAt: null } },
    select: {
      id: true,
      learnerId: true,
      parentId: true,
      reply: true,
      clipId: true,
      timeSec: true,
      groupId: true,
    },
  });
}

export async function setNoteHidden(
  instructor: Instructor,
  lessonId: string,
  noteId: string,
  hidden: boolean,
): Promise<ModResult> {
  const note = await ownedNote(instructor, lessonId, noteId);
  if (!note) return fail("That note is no longer here.");
  await db.annotation.update({ where: { id: note.id }, data: { hidden } });
  return fresh(instructor, lessonId, await threadAuthors(note));
}

export async function removeNote(
  instructor: Instructor,
  lessonId: string,
  noteId: string,
): Promise<ModResult> {
  const note = await ownedNote(instructor, lessonId, noteId);
  if (!note) return fail("That note is no longer here.");
  const authors = await threadAuthors(note);
  // Replies first: the database would otherwise only cut their link to the note.
  await db.$transaction([
    db.annotation.deleteMany({ where: { lessonId, parentId: note.id } }),
    db.annotation.delete({ where: { id: note.id } }),
  ]);
  return fresh(instructor, lessonId, authors);
}

export async function instructorReply(
  instructor: Instructor,
  lessonId: string,
  noteId: string,
  rawBody: string,
): Promise<ModResult> {
  const body = noteBodySchema.safeParse(rawBody);
  if (!body.success) return fail(body.error.issues[0]?.message ?? "Write something first.");
  const note = await ownedNote(instructor, lessonId, noteId);
  if (!note || note.reply) return fail("That note is no longer here.");
  await db.annotation.create({
    data: {
      lessonId,
      clipId: note.clipId,
      timeSec: note.timeSec,
      body: body.data,
      instructorId: instructor.id,
      parentId: note.id,
      reply: true,
      groupId: note.groupId,
    },
  });
  return fresh(instructor, lessonId);
}

export async function addGroup(
  instructor: Instructor,
  lessonId: string,
  rawName: string,
): Promise<ModResult> {
  const lesson = await ownedLesson(instructor, lessonId);
  if (!lesson) return fail(GONE);
  const name = groupNameSchema.safeParse(rawName);
  if (!name.success) return fail(name.error.issues[0]?.message ?? "Give the group a name.");
  const groups = await db.group.findMany({ where: { lessonId }, select: { name: true, position: true } });
  if (groups.length >= MAX_GROUPS) return fail(`A lesson holds up to ${MAX_GROUPS} groups.`);
  if (groups.some((g) => g.name.toLowerCase() === name.data.toLowerCase())) {
    return fail("A group with that name already exists.");
  }
  await db.group.create({
    data: { lessonId, name: name.data, position: Math.max(-1, ...groups.map((g) => g.position)) + 1 },
  });
  return fresh(instructor, lessonId);
}

export async function removeGroup(
  instructor: Instructor,
  lessonId: string,
  groupId: string,
): Promise<ModResult> {
  const lesson = await ownedLesson(instructor, lessonId);
  if (!lesson) return fail(GONE);
  const group = await db.group.findFirst({
    where: { id: groupId, lessonId },
    select: { id: true, _count: { select: { annotations: true } } },
  });
  if (!group) return fail("That group no longer exists.");
  // Without its group, a note would show to the whole class.
  if (group._count.annotations > 0) {
    return fail("This group has notes. Remove its notes first, so they do not show to the whole class.");
  }
  try {
    await db.group.delete({ where: { id: group.id } });
  } catch {
    // A note landed in the group a moment ago. The database keeps the group.
    return fail("This group has notes. Remove its notes first, so they do not show to the whole class.");
  }
  return fresh(instructor, lessonId);
}

export async function assignGroup(
  instructor: Instructor,
  lessonId: string,
  learnerId: string,
  groupId: string | null,
): Promise<ModResult> {
  const lesson = await ownedLesson(instructor, lessonId);
  if (!lesson) return fail(GONE);
  const known = await db.learner.findFirst({
    where: {
      id: learnerId,
      OR: [{ attempts: { some: { lessonId } } }, { annotations: { some: { lessonId } } }],
    },
    select: { id: true },
  });
  if (!known) return fail("That learner is not on this lesson.");
  const key = { lessonId_learnerId: { lessonId, learnerId } };
  if (!groupId) {
    await db.groupMember.deleteMany({ where: { lessonId, learnerId } });
  } else {
    const group = await db.group.findFirst({ where: { id: groupId, lessonId }, select: { id: true } });
    if (!group) return fail("That group no longer exists.");
    await db.groupMember.upsert({
      where: key,
      create: { lessonId, learnerId, groupId: group.id },
      update: { groupId: group.id },
    });
  }
  return fresh(instructor, lessonId);
}

// ---------- AI confusion report ----------

async function buildReport(instructor: Instructor, lessonId: string) {
  const lesson = await ownedLesson(instructor, lessonId);
  if (!lesson) return fail(GONE);
  const position = new Map(lesson.clips.map((c) => [c.id, c.position]));
  const [notes, people, tracks] = await Promise.all([
    reportNotes(lessonId, position),
    // Every name that might appear inside note text: learners on the lesson and the instructor.
    db.learner.findMany({
      where: { OR: [{ attempts: { some: { lessonId } } }, { annotations: { some: { lessonId } } }] },
      select: { name: true },
    }),
    db.captionTrack.findMany({
      where: { clipId: { in: lesson.clips.map((c) => c.id) } },
      orderBy: { id: "asc" },
      select: { clipId: true, cues: true },
    }),
  ]);
  const transcript = transcriptLines(
    lesson.clips.map((c) => {
      const cues = cuesSchema.safeParse(tracks.find((t) => t.clipId === c.id)?.cues ?? []);
      return { ...c, cues: cues.success ? cues.data : [] };
    }),
  );
  const prompt = reportPrompt({
    title: lesson.title,
    notes,
    names: [...people.map((p) => p.name), instructor.name ?? ""].filter(Boolean),
    // A very long transcript is left out. The notes alone still make a report.
    transcript: transcript.length > MAX_TRANSCRIPT_CHARS ? "" : transcript,
  });
  if (!prompt) return fail("Learners have not posted any notes yet.");
  return { ok: true as const, prompt };
}

/** The prompt for the free path: the instructor pastes it into their own Claude chat. */
export async function reportPromptText(
  instructor: Instructor,
  lessonId: string,
): Promise<{ ok: true; prompt: string; included: number; total: number } | Fail> {
  const built = await buildReport(instructor, lessonId);
  if (!built.ok) return built;
  const { system, user, included, total } = built.prompt;
  return { ok: true, prompt: `${system}\n\n${user}`, included, total };
}

/** The one-click path. The report is shown once and never stored. */
export async function generateReport(
  instructor: Instructor,
  lessonId: string,
): Promise<{ ok: true; report: string; included: number; total: number } | Fail> {
  const built = await buildReport(instructor, lessonId);
  if (!built.ok) return built;
  const { system, user, included, total } = built.prompt;
  const asked = await runClaude(instructor, lessonId, { system, user });
  if (!asked.ok) return asked;
  const text = asked.text.trim();
  if (!text) return fail("Claude sent back an empty report. Try again, or use the copy and paste path.");
  const cut = asked.stop === "max_tokens" ? "\n\n[The report was cut off here because it ran long.]" : "";
  return { ok: true, report: text.slice(0, 20_000) + cut, included, total };
}

/**
 * After notes change: rewrite the stored attempt totals of the learners it touched. Returns
 * the learners whose new score should go to the LMS (none when notes carry no points).
 */
export async function refreshScores(lessonId: string, learnerIds: string[]): Promise<string[]> {
  if (learnerIds.length === 0) return [];
  const lesson = await db.lesson.findUnique({ where: { id: lessonId }, select: { settings: true } });
  if (!lesson || !notesScored(parseLessonSettings(lesson.settings))) return [];
  const attempts = await db.attempt.findMany({
    where: { lessonId, learnerId: { in: learnerIds } },
    select: { id: true, learnerId: true, learner: { select: { isPreview: true } } },
  });
  if (attempts.length === 0) return [];
  await recompute(
    lessonId,
    attempts.map((a) => a.id),
  );
  return [...new Set(attempts.filter((a) => !a.learner.isPreview).map((a) => a.learnerId))];
}
