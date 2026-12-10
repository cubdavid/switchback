import { describe, expect, it } from "vitest";
import { seededShuffle, toPublicBody } from "./public";

describe("learner view of an interaction", () => {
  it("never includes correct flags, choice feedback or jump targets", () => {
    const body = toPublicBody(
      "MULTIPLE_CHOICE",
      {
        choices: [
          {
            id: "a",
            html: "A",
            correct: true,
            feedback: "SECRET-FEEDBACK",
            jumpTo: { clipPosition: 0, timeSec: 77 },
          },
          { id: "b", html: "B", correct: false },
        ],
      },
      "seed",
    );
    const json = JSON.stringify(body);
    expect(json).not.toMatch(/correct|SECRET|jumpTo|77/);
    expect(body).toEqual({
      type: "MULTIPLE_CHOICE",
      choices: [
        { id: "a", html: "A" },
        { id: "b", html: "B" },
      ],
    });
  });

  it("never includes accepted answers for blanks", () => {
    const body = toPublicBody(
      "FILL_BLANK",
      {
        text: "Parts per {{unit}}, via {{process}}.",
        blanks: [
          { id: "unit", accepted: ["million"] },
          { id: "process", accepted: ["photosynthesis"] },
        ],
      },
      "seed",
    );
    expect(JSON.stringify(body)).not.toMatch(/million|photosynthesis|accepted/);
    expect(body).toEqual({
      type: "FILL_BLANK",
      parts: [
        { text: "Parts per " },
        { blankId: "unit" },
        { text: ", via " },
        { blankId: "process" },
        { text: "." },
      ],
    });
  });

  it("never includes the free response rubric", () => {
    expect(toPublicBody("FREE_RESPONSE", { rubric: "SECRET" }, "seed")).toEqual({ type: "FREE_RESPONSE" });
  });

  it("shuffles the same way for the same seed and keeps every choice", () => {
    const items = ["a", "b", "c", "d", "e", "f"];
    expect(seededShuffle(items, "attempt-1")).toEqual(seededShuffle(items, "attempt-1"));
    expect([...seededShuffle(items, "attempt-2")].sort()).toEqual(items);
    const orders = new Set(["s1", "s2", "s3", "s4", "s5"].map((s) => seededShuffle(items, s).join("")));
    expect(orders.size).toBeGreaterThan(1);
  });

  it("sanitizes choice HTML", () => {
    const body = toPublicBody(
      "POLL",
      {
        choices: [
          { id: "a", html: "<b>A</b><script>x</script>" },
          { id: "b", html: "B" },
        ],
      },
      "seed",
    );
    expect(JSON.stringify(body)).not.toContain("script");
  });
});
