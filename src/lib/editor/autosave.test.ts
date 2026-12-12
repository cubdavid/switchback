import { describe, expect, it } from "vitest";
import { hasUnsaved, SAVED, saveStatusText, worstState } from "./autosave";

describe("auto-save status", () => {
  it("shows a problem before anything else", () => {
    expect(worstState([SAVED, { kind: "saving" }, { kind: "error", message: "Add two choices." }])).toEqual({
      kind: "error",
      message: "Add two choices.",
    });
    expect(worstState([SAVED, { kind: "dirty" }, { kind: "saving" }]).kind).toBe("saving");
    expect(worstState([SAVED, { kind: "dirty" }]).kind).toBe("dirty");
    expect(worstState([]).kind).toBe("saved");
  });
  it("knows when work is at risk", () => {
    expect(hasUnsaved([SAVED, SAVED])).toBe(false);
    expect(hasUnsaved([SAVED, { kind: "dirty" }])).toBe(true);
    expect(hasUnsaved([{ kind: "error", message: "x" }])).toBe(true);
  });
  it("says what happened and what to fix", () => {
    expect(saveStatusText(SAVED)).toBe("All changes saved");
    expect(saveStatusText({ kind: "error", message: "Give the lesson a title." })).toBe(
      "Not saved. Give the lesson a title.",
    );
  });
});
