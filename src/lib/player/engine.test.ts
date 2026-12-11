import { describe, expect, it } from "vitest";
import {
  afterJump,
  type EngineClip,
  type EngineInteraction,
  initialState,
  effectiveTime,
  normalizeSkips,
  remainingAtEnd,
  step,
} from "./engine";

const clip: EngineClip = { startSec: 0, endSec: null, skipSegments: [] };
const q = (id: string, timeSec: number, needsResponse = true, position = 0): EngineInteraction => ({
  id,
  timeSec,
  position,
  needsResponse,
});
const block = { allowSkipAhead: false };
const allow = { allowSkipAhead: true };

/** Plays from the state's current point to `to` in quarter-second steps and collects actions. */
function play(
  state: ReturnType<typeof initialState>,
  to: number,
  c: EngineClip,
  qs: EngineInteraction[],
  o = block,
) {
  let s = state;
  for (let t = Math.max(s.prev, c.startSec) + 0.25; t <= to + 1e-9; t += 0.25) {
    const r = step(s, t, c, qs, o);
    s = r.state;
    if (r.actions.length) return { state: s, actions: r.actions, at: t };
  }
  return { state: s, actions: [], at: to };
}

describe("pausing at interactions", () => {
  it("opens an interaction when playback crosses its timestamp", () => {
    const r = play(initialState(clip), 20, clip, [q("a", 10)]);
    expect(r.actions).toEqual([{ type: "open", at: 10, ids: ["a"] }]);
    expect(r.at).toBe(10);
  });

  it("skips interactions that need no response", () => {
    expect(play(initialState(clip), 20, clip, [q("a", 10, false)]).actions).toEqual([]);
  });

  it("opens interactions sharing a timestamp together, in position order", () => {
    const r = play(initialState(clip), 20, clip, [
      q("second", 10, true, 1),
      q("first", 10, true, 0),
      q("later", 10.1),
    ]);
    expect(r.actions).toEqual([{ type: "open", at: 10, ids: ["first", "second"] }]);
    // After resuming from the pause point, the next one fires.
    const again = play(r.state, 20, clip, [q("later", 10.1)]);
    expect(again.actions).toEqual([{ type: "open", at: 10.1, ids: ["later"] }]);
  });

  it("fires an interaction placed exactly at the start of the clip", () => {
    const trimmed = { ...clip, startSec: 30 };
    const r = step(initialState(trimmed), 30.1, trimmed, [q("a", 30)], block);
    expect(r.actions).toEqual([{ type: "open", at: 30, ids: ["a"] }]);
  });

  it("fires a still-unanswered interaction again after a reload at its timestamp", () => {
    const r = step(initialState(clip, 10, 10), 10.05, clip, [q("a", 10)], block);
    expect(r.actions[0]).toMatchObject({ type: "open", ids: ["a"] });
  });

  it("does not fire interactions passed over by an allowed seek", () => {
    let s = play(initialState(clip), 5, clip, [q("a", 10)], allow).state;
    const r = step(s, 40, clip, [q("a", 10)], allow);
    expect(r.actions).toEqual([]);
    s = r.state;
    expect(play(s, 45, clip, [q("a", 10)], allow).actions).toEqual([]);
  });

  it("fires again when the learner seeks back and watches through", () => {
    let s = play(initialState(clip), 30, clip, [], block).state;
    s = step(s, 5, clip, [q("a", 10)], block).state;
    expect(play(s, 30, clip, [q("a", 10)]).actions).toEqual([{ type: "open", at: 10, ids: ["a"] }]);
  });
});

describe("skip-ahead blocking (best-effort)", () => {
  it("sends a forward seek back to the furthest point watched", () => {
    const s = play(initialState(clip), 12, clip, [], block).state;
    const r = step(s, 90, clip, [], block);
    expect(r.actions).toEqual([{ type: "seek", to: 12 }]);
    expect(r.state.furthest).toBe(12);
  });

  it("allows seeking back and then forward up to the furthest point", () => {
    let s = play(initialState(clip), 60, clip, [], block).state;
    s = step(s, 10, clip, [], block).state;
    expect(step(s, 59, clip, [], block).actions).toEqual([]);
  });

  it("keeps up with double speed without false alarms", () => {
    let s = initialState(clip);
    for (let t = 0.5; t <= 30; t += 0.5) {
      const r = step(s, t, clip, [], block);
      expect(r.actions).toEqual([]);
      s = r.state;
    }
    expect(s.furthest).toBe(30);
  });

  it("does nothing when skipping is allowed", () => {
    expect(step(initialState(clip), 300, clip, [], allow).actions).toEqual([]);
  });

  it("restores the furthest point on resume", () => {
    const s = initialState(clip, 20, 80);
    expect(step(s, 75, clip, [], block).actions).toEqual([]);
    expect(step(s, 120, clip, [], block).actions).toEqual([{ type: "seek", to: 80 }]);
  });
});

describe("jumps", () => {
  it("counts the landing point as reached and fires an interaction placed there", () => {
    let s = play(initialState(clip), 10, clip, [], block).state;
    s = afterJump(s, 90);
    expect(s.furthest).toBe(90);
    const r = step(s, 90.2, clip, [q("b", 90)], block);
    expect(r.actions).toEqual([{ type: "open", at: 90, ids: ["b"] }]);
  });

  it("keeps the furthest point after a jump back", () => {
    let s = play(initialState(clip), 40, clip, [], block).state;
    s = afterJump(s, 15);
    expect(s.furthest).toBe(40);
    expect(step(s, 15.2, clip, [], block).actions).toEqual([]);
  });
});

describe("trim and skip segments", () => {
  const trimmed: EngineClip = { startSec: 10, endSec: 60, skipSegments: [{ startSec: 20, endSec: 30 }] };

  it("moves to the trimmed start", () => {
    expect(step(initialState(trimmed), 2, trimmed, [], block).actions).toEqual([{ type: "seek", to: 10 }]);
  });

  it("ends the clip at the trimmed end", () => {
    const s = play(initialState(trimmed, 55, 55), 59.5, trimmed, [], block).state;
    expect(step(s, 60, trimmed, [], block).actions).toEqual([{ type: "clipEnded" }]);
  });

  it("jumps over a skip segment without tripping the skip-ahead block", () => {
    const r = play(initialState(trimmed), 40, trimmed, [], block);
    expect(r.actions).toEqual([{ type: "seek", to: 30 }]);
    expect(step(r.state, 30.1, trimmed, [], block).actions).toEqual([]);
  });

  it("ends the clip when a skip segment runs to the end", () => {
    const c: EngineClip = { startSec: 0, endSec: 50, skipSegments: [{ startSec: 40, endSec: 50 }] };
    expect(play(initialState(c, 39, 39), 45, c, [], block).actions).toEqual([{ type: "clipEnded" }]);
  });

  it("opens an interaction placed where a skip segment starts before skipping", () => {
    const r = play(initialState(trimmed), 40, trimmed, [q("a", 20)], block);
    expect(r.actions).toEqual([{ type: "open", at: 20, ids: ["a"] }]);
  });

  it("sorts, clamps and merges skip segments", () => {
    const c: EngineClip = {
      startSec: 10,
      endSec: 100,
      skipSegments: [
        { startSec: 50, endSec: 70 },
        { startSec: 0, endSec: 15 },
        { startSec: 60, endSec: 80 },
        { startSec: 90, endSec: 200 },
        { startSec: 30, endSec: 30 },
      ],
    };
    expect(normalizeSkips(c)).toEqual([
      { startSec: 10, endSec: 15 },
      { startSec: 50, endSec: 80 },
      { startSec: 90, endSec: 100 },
    ]);
  });
});

describe("interactions that playback alone would never reach", () => {
  const trimmed: EngineClip = { startSec: 10, endSec: 60, skipSegments: [{ startSec: 20, endSec: 30 }] };

  it("moves interaction times into the watchable range", () => {
    expect(effectiveTime(trimmed, 2)).toBe(10);
    expect(effectiveTime(trimmed, 25)).toBe(20);
    expect(effectiveTime(trimmed, 30)).toBe(30);
    expect(effectiveTime(trimmed, 90)).toBe(60);
    const toEnd: EngineClip = { startSec: 0, endSec: 50, skipSegments: [{ startSec: 40, endSec: 50 }] };
    expect(effectiveTime(toEnd, 50)).toBe(40);
  });

  it("opens an interaction inside a skip segment before skipping", () => {
    const r = play(initialState(trimmed), 40, trimmed, [q("a", 25)], block);
    expect(r.actions[0]).toEqual({ type: "open", at: 20, ids: ["a"] });
  });

  it("opens an interaction on the trimmed end before the clip ends", () => {
    const s = play(initialState(trimmed, 55, 55), 59.75, trimmed, [q("a", 60)], block).state;
    const r = step(s, 59.96, trimmed, [q("a", 60)], block);
    expect(r.actions).toEqual([{ type: "open", at: 60, ids: ["a"] }]);
    expect(step(r.state, 60, trimmed, [q("a", 60, false)], block).actions).toEqual([{ type: "clipEnded" }]);
  });

  it("opens an interaction placed after the trimmed end", () => {
    const s = play(initialState(trimmed, 55, 55), 59.75, trimmed, [q("a", 75)], block).state;
    expect(step(s, 60, trimmed, [q("a", 75)], block).actions).toEqual([{ type: "open", at: 60, ids: ["a"] }]);
  });

  it("lists what is still waiting when the video reports its end", () => {
    const s = { prev: 99.8, furthest: 99.8 };
    expect(remainingAtEnd(s, clip, [q("late", 100), q("seen", 50), q("done", 100, false)])).toEqual(["late"]);
  });
});

describe("slow timers and faster playback", () => {
  it("treats a long gap as watching when the player says that much time passed", () => {
    const s = { prev: 10, furthest: 10 };
    expect(step(s, 14, clip, [], block).actions).toEqual([{ type: "seek", to: 10 }]);
    const r = step(s, 14, clip, [q("a", 12)], { allowSkipAhead: false, maxStep: 5 });
    expect(r.actions).toEqual([{ type: "open", at: 12, ids: ["a"] }]);
    expect(step(s, 14, clip, [], { allowSkipAhead: false, maxStep: 5 }).state.furthest).toBe(14);
  });
});

describe("a seek just past the furthest point with skipping off", () => {
  it("opens the question it passed and does not skip it", () => {
    const clip = { startSec: 0, endSec: 100, skipSegments: [] };
    const question = { id: "q", timeSec: 51, position: 0, needsResponse: true };
    const result = step({ prev: 10.2, furthest: 50 }, 51.5, clip, [question], { allowSkipAhead: false });
    expect(result.actions).toEqual([{ type: "open", at: 51, ids: ["q"] }]);
    expect(result.state.furthest).toBe(51);
  });
  it("still lets a seek pass questions when skipping is allowed", () => {
    const clip = { startSec: 0, endSec: 100, skipSegments: [] };
    const question = { id: "q", timeSec: 51, position: 0, needsResponse: true };
    const result = step({ prev: 10.2, furthest: 50 }, 51.5, clip, [question], { allowSkipAhead: true });
    expect(result.actions).toEqual([]);
  });
});
