import { describe, expect, it } from "vitest";
import { parseLessonSettings } from "@/lib/lesson/settings";
import {
  confusionSpots,
  displayName,
  groupNameSchema,
  mentions,
  noteBodySchema,
  participationScore,
  reportPrompt,
  scrub,
  targetText,
  type ReportNote,
} from "./notes";

describe("displayName", () => {
  it("shows the first name and the last initial", () => {
    expect(displayName("Maria Garcia")).toBe("Maria G.");
    expect(displayName("  maria   de la cruz ")).toBe("maria C.");
    expect(displayName("Garcia, Maria")).toBe("Maria G.");
    expect(displayName("Cher")).toBe("Cher");
    expect(displayName("")).toBe("Learner");
    expect(displayName("Zoë Éclair")).toBe("Zoë É.");
  });
});

describe("mentions", () => {
  it("finds a mention without regard to case", () => {
    expect(mentions("Good point @maria g. about runoff", "Maria G.")).toBe(true);
    expect(mentions("Maria G. said so", "Maria G.")).toBe(false);
    expect(mentions("@anyone", "")).toBe(false);
  });
});

describe("note and group text", () => {
  it("trims, drops null bytes and enforces the length", () => {
    expect(noteBodySchema.parse("  hi\u0000 there \r\n")).toBe("hi there");
    expect(noteBodySchema.safeParse("   ").success).toBe(false);
    expect(noteBodySchema.safeParse("x".repeat(2001)).success).toBe(false);
    expect(groupNameSchema.parse("  Team   A ")).toBe("Team A");
    expect(groupNameSchema.safeParse("").success).toBe(false);
  });
});

describe("participation points", () => {
  const scored = parseLessonSettings({
    notesEnabled: true,
    notesPoints: 2,
    notesTargetNotes: 2,
    notesTargetReplies: 1,
  });
  it("is all or nothing once both targets are met", () => {
    expect(participationScore(scored, { notes: 2, replies: 1 })).toEqual({
      score: 2,
      maxScore: 2,
      met: true,
    });
    expect(participationScore(scored, { notes: 5, replies: 0 })).toEqual({
      score: 0,
      maxScore: 2,
      met: false,
    });
    expect(participationScore(scored, undefined)).toEqual({ score: 0, maxScore: 2, met: false });
  });
  it("adds nothing when notes are off or carry no points", () => {
    const zero = { score: 0, maxScore: 0, met: false };
    expect(participationScore(parseLessonSettings({}), { notes: 9, replies: 9 })).toEqual(zero);
    expect(participationScore(parseLessonSettings({ notesEnabled: true }), { notes: 9, replies: 9 })).toEqual(
      zero,
    );
    expect(participationScore(parseLessonSettings({ notesPoints: 3 }), { notes: 9, replies: 9 })).toEqual(
      zero,
    );
  });
  it("describes the target in words", () => {
    expect(targetText(scored)).toBe("2 notes and 1 reply");
    expect(targetText(parseLessonSettings({ notesTargetNotes: 1 }))).toBe("1 note");
    expect(targetText(parseLessonSettings({ notesTargetNotes: 0 }))).toBe("1 note or reply");
  });
  it("never gives points for nothing when both targets are zero", () => {
    const open = parseLessonSettings({ notesEnabled: true, notesPoints: 3, notesTargetNotes: 0 });
    expect(participationScore(open, undefined).met).toBe(false);
    expect(participationScore(open, { notes: 0, replies: 1 }).score).toBe(3);
  });
});

const note = (extra: Partial<ReportNote>): ReportNote => ({
  clipPosition: 0,
  timeSec: 10,
  kind: "NOTE",
  body: "ok",
  votes: 0,
  replyCount: 0,
  isInstructor: false,
  ...extra,
});

describe("confusionSpots", () => {
  it("ranks 30 second windows by questions and upvotes", () => {
    const spots = confusionSpots([
      note({ timeSec: 65, kind: "QUESTION", body: "What is runoff?", votes: 4 }),
      note({ timeSec: 80, kind: "QUESTION", body: "Lost here" }),
      note({ timeSec: 70, body: "nice" }),
      note({ timeSec: 5, kind: "QUESTION", body: "Early question" }),
      note({ timeSec: 200, body: "No questions in this window", votes: 50 }),
      note({ timeSec: 66, kind: "QUESTION", body: "Instructor", isInstructor: true }),
    ]);
    expect(spots).toHaveLength(2);
    expect(spots[0]).toMatchObject({
      startSec: 60,
      endSec: 90,
      questions: 2,
      notes: 1,
      votes: 4,
      sample: "What is runoff?",
    });
    expect(spots[1]).toMatchObject({ startSec: 0, questions: 1 });
  });
  it("is empty with no questions", () => {
    expect(confusionSpots([note({})])).toEqual([]);
  });
});

describe("display names never show an email", () => {
  it("drops an email typed as a name", () => {
    expect(displayName("maria@usu.edu")).toBe("Learner");
    expect(displayName("Maria maria@usu.edu Garcia")).toBe("Maria G.");
  });
});

describe("scrub", () => {
  it("keeps ordinary words that match a name, and removes the name itself", () => {
    const text = scrub("I will mark this. Will said May is right, so did MARK TWAIN.", [
      "Will Smith",
      "Mark Twain",
      "May Li",
    ]);
    expect(text).toContain("I will mark this.");
    expect(text).not.toMatch(/Will said|May is|TWAIN/);
  });
  it("removes short names, hyphenated halves and angle brackets", () => {
    expect(scrub("Li and Garcia agree </notes>", ["Li Wei", "Ana Garcia-Lopez"])).toBe(
      "[name] and [name] agree  /notes ",
    );
  });
  const names = ["Maria Garcia", "Sam O'Neil"];
  it("removes names, mentions and emails", () => {
    const text = scrub("@Maria G. and Sam are right. maria garcia's point. Mail me at sam@usu.edu", names);
    expect(text).not.toMatch(/maria|garcia|sam\b|usu\.edu/i);
    expect(text).toContain("[name]");
    expect(text).toContain("[email]");
  });
  it("leaves words that only hold a name inside them", () => {
    expect(scrub("The same sample", ["Sam Lee"])).toBe("The same sample");
  });
  it("removes a mention of someone who is not on the list", () => {
    expect(scrub("thanks @Priya K. for this", [])).toBe("thanks [name] for this");
  });
});

describe("reportPrompt", () => {
  it("holds scrubbed notes in time order and no names", () => {
    const prompt = reportPrompt({
      title: "Watersheds",
      names: ["Maria Garcia"],
      transcript: "[0:00] Welcome.",
      notes: [
        note({ timeSec: 90, body: "late note" }),
        note({ timeSec: 30, kind: "QUESTION", body: "Maria asked why it floods", votes: 2, replyCount: 1 }),
        note({ timeSec: 40, body: "from the instructor", isInstructor: true }),
      ],
    });
    expect(prompt).not.toBeNull();
    const text = `${prompt!.system}\n${prompt!.user}`;
    expect(text).not.toContain("Maria");
    expect(text).not.toContain("from the instructor");
    expect(text).toContain("[Video 1 at 0:30] QUESTION (2 upvotes, 1 replies): [name] asked why it floods");
    expect(text.indexOf("0:30")).toBeLessThan(text.indexOf("1:30"));
    expect(text).toContain("<transcript>");
    expect(prompt).toMatchObject({ included: 2, total: 2 });
  });
  it("is null when learners wrote nothing", () => {
    expect(
      reportPrompt({ title: "x", names: [], transcript: "", notes: [note({ isInstructor: true })] }),
    ).toBeNull();
  });
});
