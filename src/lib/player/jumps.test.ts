import { describe, expect, it } from "vitest";
import { parseInteractionConfig } from "@/lib/interactions/schema";
import { resolveJump, validJump } from "./jumps";

const back = { clipPosition: 0, timeSec: 15 };
const ahead = { clipPosition: 1, timeSec: 0 };
const branch = { clipPosition: 0, timeSec: 90 };

const mc = parseInteractionConfig("MULTIPLE_CHOICE", {
  choices: [
    { id: "a", html: "A", correct: true },
    { id: "b", html: "B", correct: false, jumpTo: branch },
    { id: "c", html: "C", correct: false },
  ],
});

describe("jump logic", () => {
  it("continues when there are no rules", () => {
    expect(resolveJump("MULTIPLE_CHOICE", mc, null, { choiceId: "a" }, 1)).toBeNull();
    expect(resolveJump("MULTIPLE_CHOICE", mc, {}, { choiceId: "c" }, 0)).toBeNull();
  });

  it("follows on correct and on incorrect rules", () => {
    const rules = { onCorrect: ahead, onIncorrect: back };
    expect(resolveJump("MULTIPLE_CHOICE", mc, rules, { choiceId: "a" }, 1)).toEqual(ahead);
    expect(resolveJump("MULTIPLE_CHOICE", mc, rules, { choiceId: "c" }, 0)).toEqual(back);
  });

  it("treats partial credit as incorrect", () => {
    const config = parseInteractionConfig("CHECK_ALL", {
      choices: [
        { id: "a", html: "A", correct: true },
        { id: "b", html: "B", correct: true },
      ],
    });
    expect(resolveJump("CHECK_ALL", config, { onIncorrect: back }, { choiceIds: ["a"] }, 0.5)).toEqual(back);
  });

  it("lets a jump on the chosen answer win over the interaction rules", () => {
    const rules = { onIncorrect: back };
    expect(resolveJump("MULTIPLE_CHOICE", mc, rules, { choiceId: "b" }, 0)).toEqual(branch);
  });

  it("branches on a poll choice and ignores correct or incorrect rules for ungraded types", () => {
    const poll = parseInteractionConfig("POLL", {
      choices: [
        { id: "a", html: "A", jumpTo: branch },
        { id: "b", html: "B" },
      ],
    });
    expect(resolveJump("POLL", poll, { onCorrect: ahead }, { choiceId: "a" }, null)).toEqual(branch);
    expect(
      resolveJump("POLL", poll, { onCorrect: ahead, onIncorrect: back }, { choiceId: "b" }, null),
    ).toBeNull();
    expect(resolveJump("FREE_RESPONSE", {}, { onIncorrect: back }, { text: "x" }, null)).toBeNull();
  });

  it("drops a jump to a clip that does not exist", () => {
    expect(validJump(ahead, 1)).toBeNull();
    expect(validJump(ahead, 2)).toEqual(ahead);
    expect(validJump(null, 2)).toBeNull();
  });
});
