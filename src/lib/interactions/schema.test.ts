import { describe, expect, it } from "vitest";
import { feedbackSchema, jumpSchema, maxAttemptsSchema, parseInteractionConfig } from "./schema";

const choice = (id: string, correct: boolean) => ({ id, html: `Choice ${id}`, correct });

describe("interaction config validation", () => {
  it("accepts a multiple choice question with one correct answer", () => {
    const config = parseInteractionConfig("MULTIPLE_CHOICE", {
      choices: [choice("a", true), choice("b", false)],
    });
    expect(config.shuffle).toBe(false);
  });

  it("rejects multiple choice with zero or two correct answers", () => {
    expect(() =>
      parseInteractionConfig("MULTIPLE_CHOICE", { choices: [choice("a", false), choice("b", false)] }),
    ).toThrow();
    expect(() =>
      parseInteractionConfig("MULTIPLE_CHOICE", { choices: [choice("a", true), choice("b", true)] }),
    ).toThrow();
  });

  it("rejects duplicate choice IDs", () => {
    expect(() =>
      parseInteractionConfig("CHECK_ALL", { choices: [choice("a", true), choice("a", false)] }),
    ).toThrow();
  });

  it("requires a placeholder for every blank", () => {
    const blanks = [{ id: "x", accepted: ["one", "1"] }];
    expect(parseInteractionConfig("FILL_BLANK", { text: "Answer: {{x}}", blanks }).partialCredit).toBe(true);
    expect(() => parseInteractionConfig("FILL_BLANK", { text: "No placeholder", blanks })).toThrow();
  });

  it("rejects stray or repeated placeholders and blank accepted answers", () => {
    const blanks = [{ id: "x", accepted: ["one"] }];
    expect(() => parseInteractionConfig("FILL_BLANK", { text: "{{x}} and {{typo}}", blanks })).toThrow();
    expect(() => parseInteractionConfig("FILL_BLANK", { text: "{{x}} and {{x}}", blanks })).toThrow();
    expect(() =>
      parseInteractionConfig("FILL_BLANK", { text: "{{x}}", blanks: [{ id: "x", accepted: ["  "] }] }),
    ).toThrow();
  });

  it("rejects web embeds with credentials, localhost or IP hosts", () => {
    for (const url of ["https://user:pw@example.com", "https://localhost", "https://127.0.0.1/x"]) {
      expect(() => parseInteractionConfig("WEB_EMBED", { url, title: "x" })).toThrow();
    }
  });

  it("requires https for reflective pause images", () => {
    expect(() =>
      parseInteractionConfig("REFLECTIVE_PAUSE", { imageUrl: "javascript:alert(1)", imageAlt: "" }),
    ).toThrow();
  });

  it("validates jump rules and feedback", () => {
    expect(jumpSchema.parse({ onIncorrect: { clipPosition: 0, timeSec: 15 } }).onIncorrect?.timeSec).toBe(15);
    expect(() => jumpSchema.parse({ onCorrect: { clipPosition: -1, timeSec: 0 } })).toThrow();
    expect(feedbackSchema.parse({ correct: "Yes" })).toEqual({ correct: "Yes" });
    expect(() => feedbackSchema.parse({ correct: 5 })).toThrow();
  });

  it("allows web embeds over https only", () => {
    expect(() => parseInteractionConfig("WEB_EMBED", { url: "http://example.com", title: "x" })).toThrow();
    expect(() => parseInteractionConfig("WEB_EMBED", { url: "javascript:alert(1)", title: "x" })).toThrow();
    expect(parseInteractionConfig("WEB_EMBED", { url: "https://example.com", title: "x" }).url).toBe(
      "https://example.com",
    );
  });

  it("requires alt text when a reflective pause has an image", () => {
    expect(() =>
      parseInteractionConfig("REFLECTIVE_PAUSE", { imageUrl: "https://example.com/a.png" }),
    ).toThrow();
    expect(
      parseInteractionConfig("REFLECTIVE_PAUSE", {
        imageUrl: "https://example.com/a.png",
        imageAlt: "A glacier",
      }),
    ).toBeTruthy();
    expect(parseInteractionConfig("REFLECTIVE_PAUSE", {})).toEqual({});
  });

  it("limits attempts to 1 through 10 or unlimited", () => {
    expect(maxAttemptsSchema.parse(null)).toBeNull();
    expect(maxAttemptsSchema.parse(10)).toBe(10);
    expect(() => maxAttemptsSchema.parse(0)).toThrow();
    expect(() => maxAttemptsSchema.parse(11)).toThrow();
  });
});
