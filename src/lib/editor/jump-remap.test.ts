import { describe, expect, it } from "vitest";
import { remapConfigJumps, remapJumpRules } from "./jump-remap";

// Clip 1 was removed: old 0 stays 0, old 2 becomes 1.
const map = new Map([
  [0, 0],
  [2, 1],
]);

describe("jump remapping after clips change", () => {
  it("moves jumps to the new clip positions and drops jumps to a removed clip", () => {
    expect(
      remapJumpRules(
        { onCorrect: { clipPosition: 2, timeSec: 5 }, onIncorrect: { clipPosition: 1, timeSec: 9 } },
        map,
      ),
    ).toEqual({ onCorrect: { clipPosition: 1, timeSec: 5 } });
    expect(remapJumpRules({ onIncorrect: { clipPosition: 1, timeSec: 9 } }, map)).toBeNull();
    expect(remapJumpRules(null, map)).toBeNull();
  });

  it("rewrites per-choice jumps and leaves the rest of the config alone", () => {
    const config = {
      shuffle: true,
      choices: [
        { id: "a", html: "A", correct: true, jumpTo: { clipPosition: 2, timeSec: 3 } },
        { id: "b", html: "B", correct: false, jumpTo: { clipPosition: 1, timeSec: 3 } },
        { id: "c", html: "C", correct: false },
      ],
    };
    expect(remapConfigJumps(config, map)).toEqual({
      shuffle: true,
      choices: [
        { id: "a", html: "A", correct: true, jumpTo: { clipPosition: 1, timeSec: 3 } },
        { id: "b", html: "B", correct: false },
        { id: "c", html: "C", correct: false },
      ],
    });
    expect(remapConfigJumps({ rubric: "x" }, map)).toEqual({ rubric: "x" });
  });
});
