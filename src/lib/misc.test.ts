import { describe, expect, it } from "vitest";
import { htmlToPlain, plainToHtml } from "./html-text";
import { isAllowedInstructor } from "./instructors";
import { parseLessonSettings } from "./lesson/settings";
import { formatPreciseTimestamp, formatTimestamp, parseTimestamp } from "./time";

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
      notesEnabled: false,
      notesPoints: 0,
      notesTargetNotes: 1,
      notesTargetReplies: 0,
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

describe("parseTimestamp", () => {
  it("reads seconds, minutes and hours", () => {
    expect(parseTimestamp("90")).toBe(90);
    expect(parseTimestamp("1:30")).toBe(90);
    expect(parseTimestamp("1:02:03")).toBe(3723);
    expect(parseTimestamp(" 1:30.5 ")).toBe(90.5);
  });
  it("refuses text that is not a time", () => {
    for (const bad of ["", "abc", "1:75", "1:2:3:4", "-5", "1:", "1.5:00"]) {
      expect(parseTimestamp(bad)).toBeNull();
    }
  });
});

describe("formatPreciseTimestamp", () => {
  it("keeps tenths only when present", () => {
    expect(formatPreciseTimestamp(90)).toBe("1:30");
    expect(formatPreciseTimestamp(90.5)).toBe("1:30.5");
    expect(formatPreciseTimestamp(59.96)).toBe("1:00");
  });
});

describe("plain text and HTML", () => {
  it("round-trips symbols, spaces and line breaks", () => {
    const text = 'if x<y & y>z then stop\nTom & Jerry say "hi"';
    expect(htmlToPlain(plainToHtml(text))).toBe(text);
    expect(plainToHtml("a<b")).toBe("a&lt;b");
  });
  it("reads richer stored HTML as text", () => {
    expect(htmlToPlain("<p>One</p><p>Two &amp; three</p>")).toBe("One\nTwo & three");
  });
});
