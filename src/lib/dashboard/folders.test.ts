import { describe, expect, it } from "vitest";
import { parseClosed, pruneClosed, toggleAll, toggleClosed } from "./folders";

describe("closed folders", () => {
  it("reads a stored list and ignores anything else", () => {
    expect(parseClosed('["a","b"]')).toEqual(["a", "b"]);
    expect(parseClosed(null)).toEqual([]);
    expect(parseClosed("{oops")).toEqual([]);
    expect(parseClosed('{"a":1}')).toEqual([]);
    expect(parseClosed('["a",5,null]')).toEqual(["a"]);
  });
  it("toggles one folder", () => {
    expect(toggleClosed([], "a")).toEqual(["a"]);
    expect(toggleClosed(["a", "b"], "a")).toEqual(["b"]);
  });
  it("closes all, then opens all", () => {
    expect(toggleAll(["a"], ["a", "b"])).toEqual(["a", "b"]);
    expect(toggleAll(["a", "b"], ["a", "b"])).toEqual([]);
  });
  it("forgets folders that are gone", () => {
    expect(pruneClosed(["a", "gone"], ["a", "b"])).toEqual(["a"]);
  });
});
