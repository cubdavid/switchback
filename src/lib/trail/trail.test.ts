import { describe, expect, it } from "vitest";
import type { GbAttempt, GbLearner } from "@/lib/gradebook/types";
import { legLearners, trailCanvasCsv, trailCsv, trailGrid, type TrailGrades } from "./grades";
import { canOpen, type LegInput, type LegWork, lessonAvailable, trailSummary } from "./progress";
import { parseTextContent, parseTrailProgress, parseTrailSettings } from "./schema";

const leg = (id: string, over: Partial<LegInput> = {}): LegInput => ({
  id,
  title: `Section ${id}`,
  type: "QUIZ",
  counts: true,
  available: true,
  maxScore: 5,
  ...over,
});
const work = (over: Partial<LegWork> = {}): LegWork => ({
  started: true,
  done: true,
  score: 0,
  ungraded: 0,
  ...over,
});

describe("trailSummary", () => {
  const legs = [
    leg("a", { type: "TEXT_PAGE", maxScore: 0 }),
    leg("b", { maxScore: 10 }),
    leg("c", { maxScore: 5 }),
  ];

  it("sums points across the sections that count", () => {
    const s = trailSummary(legs, { a: work(), b: work({ score: 7 }), c: work({ score: 5 }) }, false);
    expect(s.score).toBe(12);
    expect(s.maxScore).toBe(15);
    expect(s.complete).toBe(true);
    expect(s.nextLegId).toBeNull();
  });

  it("weighs sections by their points, not equally", () => {
    const s = trailSummary(
      [leg("big", { maxScore: 20 }), leg("small", { maxScore: 2 })],
      { big: work({ score: 20 }), small: work({ score: 0 }) },
      false,
    );
    expect(s.score / s.maxScore).toBeCloseTo(20 / 22);
  });

  it("leaves practice sections out of the score and still requires them", () => {
    const practice = [leg("a", { counts: false, maxScore: 4 }), leg("b", { maxScore: 6 })];
    const s = trailSummary(practice, { a: work({ score: 4, done: false }), b: work({ score: 3 }) }, false);
    expect(s.score).toBe(3);
    expect(s.maxScore).toBe(6);
    expect(s.complete).toBe(false);
    expect(s.doneCount).toBe(1);
  });

  it("counts points possible for sections the learner has not opened", () => {
    const s = trailSummary(legs, {}, false);
    expect(s.score).toBe(0);
    expect(s.maxScore).toBe(15);
    expect(s.legs.map((l) => l.state)).toEqual(["not_started", "not_started", "not_started"]);
    expect(s.nextLegId).toBe("a");
  });

  it("locks later sections when the Trail runs in order", () => {
    const s = trailSummary(legs, { a: work() }, true);
    expect(s.legs.map((l) => l.state)).toEqual(["done", "not_started", "locked"]);
    expect(canOpen(s.legs[1])).toBe(true);
    expect(canOpen(s.legs[2])).toBe(false);
    expect(s.nextLegId).toBe("b");
  });

  it("opens the next section only when the one before is done, not merely started", () => {
    const s = trailSummary(legs, { a: work(), b: work({ done: false, score: 3 }) }, true);
    expect(s.legs.map((l) => l.state)).toEqual(["done", "in_progress", "locked"]);
    expect(s.score).toBe(3);
  });

  it("keeps a finished section open even when an earlier one is not done", () => {
    const s = trailSummary(legs, { c: work({ score: 5 }) }, true);
    expect(s.legs.map((l) => l.state)).toEqual(["not_started", "locked", "done"]);
  });

  it("leaves every section open without the in-order setting", () => {
    const s = trailSummary(legs, {}, false);
    expect(s.legs.every(canOpen)).toBe(true);
  });

  it("skips an unavailable section: no points, no lock, no work", () => {
    const withGap = [leg("a"), leg("gone", { available: false }), leg("c")];
    const s = trailSummary(withGap, { a: work({ score: 5 }), gone: work({ score: 5 }) }, true);
    expect(s.legs.map((l) => l.state)).toEqual(["done", "unavailable", "not_started"]);
    expect(s.maxScore).toBe(10);
    expect(s.score).toBe(5);
    expect(s.totalCount).toBe(2);
    expect(canOpen(s.legs[1])).toBe(false);
  });

  it("is never complete with no sections", () => {
    expect(trailSummary([], {}, false).complete).toBe(false);
  });

  it("adds up answers waiting for grading", () => {
    const s = trailSummary(legs, { b: work({ ungraded: 2 }), c: work({ ungraded: 1 }) }, false);
    expect(s.ungraded).toBe(3);
  });
});

describe("lessonAvailable", () => {
  const video = { kind: "VIDEO" as const, status: "DRAFT" as const, questionCount: 2 };
  const questions = { kind: "QUESTIONS" as const, status: "DRAFT" as const, questionCount: 0 };

  it("holds back a draft video lesson from learners, not from its owner", () => {
    expect(lessonAvailable("VIDEO_LESSON", video)).toBe(false);
    expect(lessonAvailable("VIDEO_LESSON", video, true)).toBe(true);
    expect(lessonAvailable("VIDEO_LESSON", { ...video, status: "PUBLISHED" })).toBe(true);
  });

  it("holds back a question set with no questions", () => {
    expect(lessonAvailable("QUIZ", questions)).toBe(false);
    expect(lessonAvailable("QUIZ", { ...questions, questionCount: 1 })).toBe(true);
  });

  it("refuses a missing lesson and a lesson of the wrong kind", () => {
    expect(lessonAvailable("QUIZ", null)).toBe(false);
    expect(lessonAvailable("DISCUSSION", { ...video, status: "PUBLISHED" })).toBe(false);
    expect(lessonAvailable("VIDEO_LESSON", { ...questions, questionCount: 3 })).toBe(false);
  });
});

describe("stored JSON", () => {
  it("fills defaults and survives bad data", () => {
    expect(parseTrailSettings(null)).toEqual({ inOrder: false });
    expect(parseTrailSettings({ inOrder: true })).toEqual({ inOrder: true });
    expect(parseTrailSettings("nope")).toEqual({ inOrder: false });
    expect(parseTextContent({ html: "<p>Hi</p>" })).toEqual({ html: "<p>Hi</p>" });
    expect(parseTextContent(7)).toEqual({ html: "" });
    expect(parseTrailProgress({ a: { done: true } })).toEqual({ a: { done: true } });
    expect(parseTrailProgress({ a: "yes" })).toEqual({});
  });
});

const attempt = (over: Partial<GbAttempt>): GbAttempt => ({
  id: "x",
  order: 1,
  completed: true,
  startedAt: "2026-01-01T00:00:00.000Z",
  completedAt: null,
  timeSpentSec: 0,
  score: 0,
  maxScore: 5,
  notesScore: 0,
  ungraded: 0,
  responses: [],
  ...over,
});
const learner = (key: string, name: string, attempts: GbAttempt[]): GbLearner => ({
  key,
  name,
  email: key,
  signIns: 1,
  attempts,
});

describe("Trail grades", () => {
  const legs = [leg("text", { type: "TEXT_PAGE", maxScore: 0 }), leg("quiz", { maxScore: 5 })];
  const ada = learner("ada@x.test", "Ada Lovelace", [attempt({ score: 4 })]);
  const ben = learner("ben@x.test", "Ben Franklin", [attempt({ score: 2, completed: false })]);

  it("reads each learner's counted attempt", () => {
    const retake = learner("ada@x.test", "Ada Lovelace", [
      attempt({ id: "1", score: 1 }),
      attempt({ id: "2", order: 2, score: 5 }),
      attempt({ id: "3", order: 3, score: 0, completed: false }),
    ]);
    expect(legLearners([retake])[0].work).toEqual({ started: true, done: true, score: 5, ungraded: 0 });
  });

  const roster = [
    { key: "ben@x.test", name: "Ben Franklin", email: "ben@x.test" },
    { key: "ada@x.test", name: "Ada Lovelace", email: "ada@x.test" },
  ];
  const outsider = learner("out@x.test", "Out Sider", [attempt({ score: 5 })]);
  const grid = trailGrid(
    legs,
    {
      text: [{ key: "ada@x.test", name: "Ada Lovelace", email: "ada@x.test", work: work() }],
      quiz: legLearners([ben, ada, outsider]),
    },
    roster,
  );

  it("lists only learners who joined the Trail", () => {
    expect(grid.some((r) => r.key === "out@x.test")).toBe(false);
    const quiet = trailGrid(legs, {}, [{ key: "new@x.test", name: "New Person", email: "new@x.test" }]);
    expect(quiet[0]).toMatchObject({ score: 0, maxScore: 5, doneCount: 0, complete: false });
  });

  it("builds one row per learner across sections, sorted by name", () => {
    expect(grid.map((r) => r.name)).toEqual(["Ada Lovelace", "Ben Franklin"]);
    expect(grid[0]).toMatchObject({ score: 4, maxScore: 5, complete: true, doneCount: 2 });
    expect(grid[1]).toMatchObject({ score: 2, maxScore: 5, complete: false, doneCount: 0 });
    expect(grid[1].legs.text).toBeUndefined();
  });

  it("prefers finished work when one email has two records for a section", () => {
    const rows = trailGrid(
      legs,
      {
        quiz: [
          { key: "k", name: "Kim", email: "k", work: work({ done: false, score: 1 }) },
          { key: "k", name: "Kim", email: "k", work: work({ score: 3 }) },
          { key: "k", name: "Kim", email: "k", work: work({ done: false, score: 0 }) },
        ],
      },
      [{ key: "k", name: "Kim", email: "k" }],
    );
    expect(rows[0].legs.quiz?.score).toBe(3);
  });

  const grades: TrailGrades = {
    trailId: "t",
    title: "Watershed unit (2026)",
    legs: legs.map((l) => ({ ...l, lessonId: null })),
    maxScore: 5,
    rows: grid,
  };

  it("writes the per-learner file", () => {
    const lines = trailCsv(grades).trim().split("\r\n");
    expect(lines[0]).toContain("S1 Section text (status)");
    expect(lines[0]).toContain("S2 Section quiz (score of 5)");
    expect(lines[1]).toBe("Ada Lovelace,ada@x.test,2,2,4,5,80,0,Done,Done,4");
    expect(lines[2]).toBe("Ben Franklin,ben@x.test,0,2,2,5,40,0,Not started,In progress,2");
  });

  it("leaves the Canvas score empty until the Trail is finished and graded", () => {
    const lines = trailCanvasCsv(grades).trim().split("\r\n");
    expect(lines[0]).toBe("Student,ID,SIS User ID,SIS Login ID,Section,Watershed unit [2026]");
    expect(lines[1]).toBe("    Points Possible,,,,,5");
    expect(lines[2]).toBe('"Lovelace, Ada",,,ada@x.test,,4');
    expect(lines[3]).toBe('"Franklin, Ben",,,ben@x.test,,');
    const waiting = { ...grades, rows: grid.map((r) => ({ ...r, ungraded: 1 })) };
    expect(trailCanvasCsv(waiting).trim().split("\r\n")[2]).toBe('"Lovelace, Ada",,,ada@x.test,,');
  });
});
