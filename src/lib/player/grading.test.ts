import { describe, expect, it } from "vitest";
import { parseInteractionConfig } from "@/lib/interactions/schema";
import { answerSchemas, gradeAnswer, pointsEarned, roundScore } from "./grading";

const mc = parseInteractionConfig("MULTIPLE_CHOICE", {
  choices: [
    { id: "a", html: "A", correct: true },
    { id: "b", html: "B", correct: false },
  ],
});
const checkAll = (partialCredit: boolean) =>
  parseInteractionConfig("CHECK_ALL", {
    choices: [
      { id: "a", html: "A", correct: true },
      { id: "b", html: "B", correct: true },
      { id: "c", html: "C", correct: false },
      { id: "d", html: "D", correct: true },
    ],
    partialCredit,
  });
const blanks = (partialCredit: boolean) =>
  parseInteractionConfig("FILL_BLANK", {
    text: "{{unit}} and {{name}}",
    blanks: [
      { id: "unit", accepted: ["million"] },
      { id: "name", accepted: ["Photosynthesis", "photo synthesis"], caseSensitive: true },
    ],
    partialCredit,
  });

describe("multiple choice", () => {
  it("gives full credit for the correct choice and none otherwise", () => {
    expect(gradeAnswer("MULTIPLE_CHOICE", mc, { choiceId: "a" }).fraction).toBe(1);
    expect(gradeAnswer("MULTIPLE_CHOICE", mc, { choiceId: "b" }).fraction).toBe(0);
  });
  it("rejects a choice the question does not have", () => {
    expect(() => gradeAnswer("MULTIPLE_CHOICE", mc, { choiceId: "zzz" })).toThrow();
  });
});

describe("check all that apply", () => {
  it("gives full credit for exactly the correct set", () => {
    expect(gradeAnswer("CHECK_ALL", checkAll(true), { choiceIds: ["a", "b", "d"] }).fraction).toBe(1);
  });
  it("gives partial credit as right picks minus wrong picks", () => {
    expect(gradeAnswer("CHECK_ALL", checkAll(true), { choiceIds: ["a", "b"] }).fraction).toBeCloseTo(2 / 3);
    expect(gradeAnswer("CHECK_ALL", checkAll(true), { choiceIds: ["a", "b", "c"] }).fraction).toBeCloseTo(
      1 / 3,
    );
    expect(
      gradeAnswer("CHECK_ALL", checkAll(true), { choiceIds: ["a", "b", "c", "d"] }).fraction,
    ).toBeCloseTo(2 / 3);
  });
  it("never goes below zero", () => {
    expect(gradeAnswer("CHECK_ALL", checkAll(true), { choiceIds: ["c"] }).fraction).toBe(0);
    expect(gradeAnswer("CHECK_ALL", checkAll(true), { choiceIds: [] }).fraction).toBe(0);
  });
  it("is all or nothing when partial credit is off", () => {
    expect(gradeAnswer("CHECK_ALL", checkAll(false), { choiceIds: ["a", "b"] }).fraction).toBe(0);
    expect(gradeAnswer("CHECK_ALL", checkAll(false), { choiceIds: ["a", "b", "d"] }).fraction).toBe(1);
  });
  it("ignores duplicate picks and rejects unknown ones", () => {
    expect(gradeAnswer("CHECK_ALL", checkAll(true), { choiceIds: ["a", "a", "b", "d"] }).fraction).toBe(1);
    expect(() => gradeAnswer("CHECK_ALL", checkAll(true), { choiceIds: ["nope"] })).toThrow();
  });
});

describe("fill in the blank", () => {
  it("accepts any listed answer, ignoring case and extra spaces by default", () => {
    const answer = { blanks: { unit: "  MILLION ", name: "photo   synthesis" } };
    expect(gradeAnswer("FILL_BLANK", blanks(true), answer).fraction).toBe(1);
  });
  it("respects case-sensitive blanks", () => {
    const answer = { blanks: { unit: "million", name: "photosynthesis" } };
    expect(gradeAnswer("FILL_BLANK", blanks(true), answer).fraction).toBe(0.5);
  });
  it("gives partial credit per blank, or none when partial credit is off", () => {
    const answer = { blanks: { unit: "million", name: "wrong" } };
    expect(gradeAnswer("FILL_BLANK", blanks(true), answer).fraction).toBe(0.5);
    expect(gradeAnswer("FILL_BLANK", blanks(false), answer).fraction).toBe(0);
  });
  it("treats missing and empty blanks as wrong", () => {
    expect(gradeAnswer("FILL_BLANK", blanks(true), { blanks: {} }).fraction).toBe(0);
    expect(gradeAnswer("FILL_BLANK", blanks(true), { blanks: { unit: " ", name: "" } }).fraction).toBe(0);
  });
});

describe("types with no automatic score", () => {
  it("returns no fraction", () => {
    expect(gradeAnswer("FREE_RESPONSE", {}, { text: "An answer" }).fraction).toBeNull();
    expect(gradeAnswer("REFLECTIVE_PAUSE", {}, {}).fraction).toBeNull();
    const poll = parseInteractionConfig("POLL", {
      choices: [
        { id: "a", html: "A" },
        { id: "b", html: "B" },
      ],
    });
    expect(gradeAnswer("POLL", poll, { choiceId: "a" }).fraction).toBeNull();
    expect(() => gradeAnswer("POLL", poll, { choiceId: "x" })).toThrow();
  });
});

describe("scores and answer shapes", () => {
  it("rounds to two decimals in one place", () => {
    expect(pointsEarned(1 / 3, 1)).toBe(0.33);
    expect(pointsEarned(2 / 3, 3)).toBe(2);
    expect(roundScore(1.005)).toBe(1.01);
    expect(roundScore(0.33 + 0.33 + 0.34)).toBe(1);
  });
  it("rejects malformed answers", () => {
    expect(() => answerSchemas.MULTIPLE_CHOICE.parse({})).toThrow();
    expect(() => answerSchemas.FREE_RESPONSE.parse({ text: "   " })).toThrow();
    expect(() => answerSchemas.CHECK_ALL.parse({ choiceIds: "a" })).toThrow();
  });
});
