import { describe, expect, it } from "vitest";
import { attemptsCsv, canvasCsv, canvasName, csvCell, toCsv } from "./csv";
import {
  attemptTotals,
  countedAttempt,
  describeAnswer,
  groupLearners,
  percentText,
  questionStats,
  type RawAttempt,
} from "./summary";
import type { Gradebook } from "./types";

const mc = {
  choices: [
    { id: "a", html: "<p>Photosynthesis</p>", correct: true },
    { id: "b", html: "Volcanoes", correct: false },
  ],
};
const interactions = [
  { id: "q1", type: "MULTIPLE_CHOICE" as const, points: 1, config: mc },
  { id: "q2", type: "FREE_RESPONSE" as const, points: 3, config: {} },
  {
    id: "q3",
    type: "POLL" as const,
    points: 0,
    config: {
      choices: [
        { id: "n", html: "North" },
        { id: "s", html: "South" },
      ],
    },
  },
];

describe("attemptTotals", () => {
  it("adds scores, prefers the manual score and counts ungraded free responses", () => {
    const totals = attemptTotals(interactions, [
      { interactionId: "q1", autoScore: 1, manualScore: 0.5 },
      { interactionId: "q2", autoScore: null, manualScore: null },
      { interactionId: "gone", autoScore: 5, manualScore: null },
    ]);
    expect(totals).toEqual({ score: 0.5, maxScore: 4, ungraded: 1 });
  });
  it("leaves a zero-point free response out of the ungraded count", () => {
    const free = [{ id: "q", type: "FREE_RESPONSE" as const, points: 0 }];
    expect(attemptTotals(free, [{ interactionId: "q", autoScore: null, manualScore: null }]).ungraded).toBe(
      0,
    );
  });
  it("stops counting a free response as ungraded once it has a manual score, even zero", () => {
    const totals = attemptTotals(interactions, [{ interactionId: "q2", autoScore: null, manualScore: 0 }]);
    expect(totals).toEqual({ score: 0, maxScore: 4, ungraded: 0 });
  });
});

describe("describeAnswer", () => {
  it("names choices and joins several", () => {
    expect(describeAnswer("MULTIPLE_CHOICE", mc, { choiceId: "a" })).toBe("Photosynthesis");
    expect(describeAnswer("MULTIPLE_CHOICE", mc, { choiceId: "zz" })).toBe("(removed choice)");
    const checkAll = { choices: mc.choices, shuffle: false, partialCredit: true };
    expect(describeAnswer("CHECK_ALL", checkAll, { choiceIds: ["a", "b"] })).toBe(
      "Photosynthesis; Volcanoes",
    );
  });
  it("lists blanks in the order of the sentence", () => {
    const config = {
      text: "{{x}} and {{y}}",
      blanks: [
        { id: "x", accepted: ["one"] },
        { id: "y", accepted: ["two"] },
      ],
    };
    expect(describeAnswer("FILL_BLANK", config, { blanks: { y: "two", x: " one " } })).toBe("one; two");
    expect(describeAnswer("FILL_BLANK", config, { blanks: { x: "one" } })).toBe("one; (blank)");
  });
  it("returns the text of a free response and survives bad data", () => {
    expect(describeAnswer("FREE_RESPONSE", {}, { text: "Because of leaves." })).toBe("Because of leaves.");
    expect(describeAnswer("FREE_RESPONSE", {}, { nope: 1 })).toBe("");
    expect(describeAnswer("REFLECTIVE_PAUSE", {}, {})).toBe("Viewed");
  });
});

describe("class notes points in the total", () => {
  const interactions = [{ id: "q1", type: "MULTIPLE_CHOICE" as const, points: 2 }];
  const responses = [{ interactionId: "q1", autoScore: 2, manualScore: null }];
  it("adds participation points to the score and to the points possible", () => {
    expect(attemptTotals(interactions, responses, { score: 5, maxScore: 5 })).toEqual({
      score: 7,
      maxScore: 7,
      ungraded: 0,
    });
    expect(attemptTotals(interactions, responses, { score: 0, maxScore: 5 })).toMatchObject({
      score: 2,
      maxScore: 7,
    });
  });
  it("leaves the total alone when notes carry no points", () => {
    expect(attemptTotals(interactions, responses)).toMatchObject({ score: 2, maxScore: 2 });
  });
});

const raw = (over: Partial<RawAttempt>): RawAttempt => ({
  id: "a1",
  learnerId: "l1",
  learnerName: "Ada Lovelace",
  learnerEmail: "ada@example.edu",
  completed: true,
  startedAt: "2026-12-01T10:00:00.000Z",
  completedAt: "2026-12-01T10:10:00.000Z",
  timeSpentSec: 600,
  score: 3,
  maxScore: 4,
  notesScore: 0,
  ungraded: 0,
  responses: [],
  ...over,
});

describe("groupLearners", () => {
  it("joins sign-ins that share an email and counts the newest attempt", () => {
    const learners = groupLearners([
      raw({
        id: "late",
        learnerId: "l2",
        learnerEmail: "ADA@example.edu",
        startedAt: "2026-12-03T10:00:00.000Z",
        score: 1,
      }),
      raw({ id: "early" }),
      raw({ id: "other", learnerId: "l3", learnerName: "Zed", learnerEmail: null }),
      raw({ id: "other2", learnerId: "l4", learnerName: "Bo", learnerEmail: null }),
    ]);
    expect(learners.map((l) => l.name)).toEqual(["Ada Lovelace", "Bo", "Zed"]);
    const ada = learners[0];
    expect(ada.signIns).toBe(2);
    expect(ada.attempts.map((a) => [a.id, a.order])).toEqual([
      ["early", 1],
      ["late", 2],
    ]);
    expect(countedAttempt(ada).id).toBe("late");
  });
  it("counts the newest completed attempt and falls back to one in progress", () => {
    const [ada] = groupLearners([
      raw({ id: "done" }),
      raw({
        id: "started",
        learnerId: "l2",
        startedAt: "2026-12-05T10:00:00.000Z",
        completed: false,
        completedAt: null,
      }),
    ]);
    expect(countedAttempt(ada).id).toBe("done");
    const [solo] = groupLearners([raw({ id: "only", completed: false, completedAt: null })]);
    expect(countedAttempt(solo).id).toBe("only");
  });
});

describe("questionStats", () => {
  it("averages scored answers and counts choices", () => {
    const stats = questionStats(interactions, [
      { interactionId: "q1", answer: { choiceId: "a" }, autoScore: 1, manualScore: null },
      { interactionId: "q1", answer: { choiceId: "b" }, autoScore: 0, manualScore: null },
      { interactionId: "q2", answer: { text: "x" }, autoScore: null, manualScore: null },
      { interactionId: "q2", answer: { text: "y" }, autoScore: null, manualScore: 3 },
      { interactionId: "q3", answer: { choiceId: "s" }, autoScore: null, manualScore: null },
    ]);
    expect(stats[0]).toMatchObject({ answered: 2, average: 0.5, fullCredit: 1 });
    expect(stats[0].choices).toEqual([
      { label: "Photosynthesis", count: 1, correct: true },
      { label: "Volcanoes", count: 1, correct: false },
    ]);
    // Only the graded free response counts toward the average.
    expect(stats[1]).toMatchObject({ answered: 2, average: 1, fullCredit: 1 });
    expect(stats[2]).toMatchObject({ answered: 1, average: null });
    expect(stats[2].choices[1]).toEqual({ label: "South", count: 1, correct: null });
  });
});

describe("csv", () => {
  it("quotes cells and disarms formulas", () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("-5 degrees")).toBe("'-5 degrees");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell("-5")).toBe("-5");
    expect(csvCell("+3.5")).toBe("+3.5");
    expect(csvCell(null)).toBe("");
    expect(
      toCsv([
        ["a", 1],
        ["b\nc", null],
      ]),
    ).toBe('a,1\r\n"b\nc",\r\n');
  });
  it("writes names the Canvas way", () => {
    expect(canvasName("Ada Lovelace")).toBe("Lovelace, Ada");
    expect(canvasName("Mary Ann Evans")).toBe("Evans, Mary Ann");
    expect(canvasName("Cher")).toBe("Cher");
    expect(canvasName("Lovelace, Ada")).toBe("Lovelace, Ada");
  });

  const gradebook: Gradebook = {
    lessonId: "x",
    trail: null,
    title: "Carbon cycle",
    shareSlug: "s",
    maxScore: 4,
    notesMaxScore: 0,
    interactions: [
      {
        id: "q1",
        type: "MULTIPLE_CHOICE",
        promptText: "Which process?",
        promptHtml: "",
        points: 1,
        timeSec: 5,
        clipIndex: 0,
      },
    ],
    stats: [],
    learners: groupLearners([
      raw({
        id: "one",
        responses: [
          {
            id: "r",
            interactionId: "q1",
            tries: 1,
            answerText: "=cmd",
            autoScore: 1,
            manualScore: null,
            comment: "",
            gradedAt: null,
          },
        ],
      }),
      raw({
        id: "two",
        startedAt: "2026-12-02T10:00:00.000Z",
        completed: false,
        completedAt: null,
        score: 0,
      }),
    ]),
  };

  it("lists every attempt with answers", () => {
    const lines = attemptsCsv(gradebook).trim().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("Q1 Which process? (answer)");
    expect(lines[1]).toBe(
      "Ada Lovelace,ada@example.edu,1,yes,Completed,2026-12-01 10:00:00,2026-12-01 10:10:00,10,3,4,75,0,'=cmd,1,",
    );
    expect(lines[2]).toContain(",2,no,In progress,");
  });
  it("writes the Canvas import layout with the counted attempt", () => {
    expect(canvasCsv(gradebook)).toBe(
      'Student,ID,SIS User ID,SIS Login ID,Section,Carbon cycle\r\n    Points Possible,,,,,4\r\n"Lovelace, Ada",,,ada@example.edu,,3\r\n',
    );
    // Not final yet: the cell stays empty, and a trailing "(12)" cannot pass as an assignment ID.
    const open = { ...gradebook, title: "Week 3 (12)", learners: groupLearners([raw({ ungraded: 1 })]) };
    expect(canvasCsv(open)).toContain("Section,Week 3 [12]\r\n");
    expect(canvasCsv(open)).toContain('"Lovelace, Ada",,,ada@example.edu,,\r\n');
  });
});

describe("percentText", () => {
  it("rounds and handles zero points", () => {
    expect(percentText(1, 3)).toBe("33%");
    expect(percentText(0, 0)).toBe("–");
  });
});
