import { describe, expect, it } from "vitest";
import { attemptsLeft, bestScore, canRetry, canSubmit, responseState } from "./attempts";

describe("attempt rules", () => {
  it("counts attempts left, with null for unlimited", () => {
    expect(attemptsLeft(0, 1)).toBe(1);
    expect(attemptsLeft(3, 10)).toBe(7);
    expect(attemptsLeft(12, 10)).toBe(0);
    expect(attemptsLeft(99, null)).toBeNull();
  });

  it("allows graded submissions until the limit", () => {
    expect(canSubmit("MULTIPLE_CHOICE", 0, 1)).toBe(true);
    expect(canSubmit("MULTIPLE_CHOICE", 1, 1)).toBe(false);
    expect(canSubmit("FILL_BLANK", 9, 10)).toBe(true);
    expect(canSubmit("FILL_BLANK", 10, 10)).toBe(false);
    expect(canSubmit("CHECK_ALL", 500, null)).toBe(true);
  });

  it("allows one submission for types with no automatic score, whatever the limit", () => {
    for (const type of ["FREE_RESPONSE", "POLL", "DISCUSSION", "REFLECTIVE_PAUSE", "WEB_EMBED"] as const) {
      expect(canSubmit(type, 0, 1)).toBe(true);
      expect(canSubmit(type, 1, null)).toBe(false);
    }
  });

  it("offers a retry only when short of full credit with attempts left", () => {
    expect(canRetry("MULTIPLE_CHOICE", 1, 2, 0, 1)).toBe(true);
    expect(canRetry("MULTIPLE_CHOICE", 2, 2, 0, 1)).toBe(false);
    expect(canRetry("MULTIPLE_CHOICE", 1, 2, 1, 1)).toBe(false);
    expect(canRetry("CHECK_ALL", 1, null, 0.67, 1)).toBe(true);
    expect(canRetry("MULTIPLE_CHOICE", 0, 2, null, 1)).toBe(false);
    expect(canRetry("POLL", 1, null, null, 0)).toBe(false);
  });

  it("keeps the best score across tries", () => {
    expect(bestScore(null, 0.5)).toBe(0.5);
    expect(bestScore(0.67, 0.33)).toBe(0.67);
    expect(bestScore(0.33, 1)).toBe(1);
  });

  it("describes the response state", () => {
    expect(responseState("MULTIPLE_CHOICE", 1, 1)).toBe("correct");
    expect(responseState("CHECK_ALL", 0.5, 1)).toBe("partial");
    expect(responseState("FILL_BLANK", 0, 1)).toBe("incorrect");
    expect(responseState("FREE_RESPONSE", null, 3)).toBe("pending");
    expect(responseState("POLL", null, 0)).toBe("done");
  });
});
