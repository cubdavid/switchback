import { describe, expect, it } from "vitest";
import { isAllowedInstructor } from "./instructors";
import { parseLessonSettings } from "./lesson/settings";
import { formatTimestamp } from "./time";

describe("instructor allowlist", () => {
  it("matches case-insensitively and ignores spaces", () => {
    expect(isAllowedInstructor("Prof@USU.edu", "a@b.com, prof@usu.edu")).toBe(true);
  });
  it("denies everyone else, including when the list is empty", () => {
    expect(isAllowedInstructor("x@y.com", "a@b.com")).toBe(false);
    expect(isAllowedInstructor("x@y.com", "")).toBe(false);
    expect(isAllowedInstructor(null, "a@b.com")).toBe(false);
  });
});

describe("lesson settings", () => {
  it("fills in defaults", () => {
    expect(parseLessonSettings(null)).toEqual({
      allowSkipAhead: false,
      allowSpeedChange: true,
      allowRetakes: false,
      showCaptions: true,
      showTranscript: true,
    });
  });
});

describe("formatTimestamp", () => {
  it("formats minutes and hours", () => {
    expect(formatTimestamp(5)).toBe("0:05");
    expect(formatTimestamp(125.9)).toBe("2:05");
    expect(formatTimestamp(3725)).toBe("1:02:05");
  });
});
