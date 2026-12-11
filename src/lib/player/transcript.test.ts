import { describe, expect, it } from "vitest";
import {
  activeCueIndex,
  cueClock,
  currentCueIndex,
  groupTracks,
  highlight,
  playableCues,
  searchCues,
  spokenClock,
} from "./transcript";

const cue = (startSec: number, endSec: number, text: string) => ({ startSec, endSec, text });
const cues = [
  cue(0, 4, "Welcome to the course."),
  cue(5, 9, "A watershed drains to one stream."),
  cue(9, 14, "Café owners use water too."),
];

describe("playableCues", () => {
  it("keeps cues inside the trim and outside skipped segments", () => {
    const clip = { startSec: 4.5, endSec: 12, skipSegments: [{ startSec: 9, endSec: 10 }] };
    expect(playableCues(cues, clip).map((c) => c.startSec)).toEqual([5]);
    expect(playableCues(cues, { startSec: 0, endSec: null, skipSegments: [] })).toHaveLength(3);
  });
});

describe("activeCueIndex and currentCueIndex", () => {
  it("finds the cue being spoken, or none in a gap", () => {
    expect(activeCueIndex(cues, 0)).toBe(0);
    expect(activeCueIndex(cues, 4.5)).toBe(-1);
    expect(activeCueIndex(cues, 9)).toBe(2);
    expect(activeCueIndex(cues, 20)).toBe(-1);
    expect(activeCueIndex([], 1)).toBe(-1);
    // A long cue stays on screen after a short one inside it ends.
    expect(activeCueIndex([cue(0, 10, "long"), cue(2, 4, "short")], 5)).toBe(0);
  });
  it("marks the last cue spoken in a gap", () => {
    expect(currentCueIndex(cues, 4.5)).toBe(0);
    expect(currentCueIndex(cues, 20)).toBe(2);
    expect(currentCueIndex(cues, -1)).toBe(-1);
  });
});

describe("search and highlight", () => {
  it("matches without regard to case or accents", () => {
    expect(searchCues(cues, "WATERSHED")).toEqual([1]);
    expect(searchCues(cues, "cafe")).toEqual([2]);
    expect(searchCues(cues, "water")).toEqual([1, 2]);
    expect(searchCues(cues, "  ")).toEqual([]);
    expect(searchCues(cues, "zebra")).toEqual([]);
  });
  it("splits text around each match and keeps the original letters", () => {
    expect(highlight("Café owners use water too.", "cafe")).toEqual([
      { text: "Café", hit: true },
      { text: " owners use water too.", hit: false },
    ]);
    expect(highlight("water, Water", "water").filter((p) => p.hit)).toHaveLength(2);
    expect(highlight("plain", "")).toEqual([{ text: "plain", hit: false }]);
  });
  it("matches text stored with separate accent marks", () => {
    const nfd = [cue(0, 1, "cafe\u0301 au lait")];
    expect(searchCues(nfd, "cafe au")).toEqual([0]);
    expect(searchCues(cues, "cafe\u0301")).toEqual([2]);
    expect(highlight("cafe\u0301 au lait", "café")[0]).toEqual({ text: "café", hit: true });
  });
  it("treats the query as text, never as a pattern", () => {
    expect(searchCues([cue(0, 1, "cost (USD) is 5.")], "(usd)")).toEqual([0]);
    expect(searchCues(cues, ".*")).toEqual([]);
  });
});

describe("clocks", () => {
  it("formats times for eyes and for speech", () => {
    expect(cueClock(75)).toBe("1:15");
    expect(cueClock(3675)).toBe("1:01:15");
    expect(spokenClock(75)).toBe("1 minute 15 seconds");
    expect(spokenClock(1)).toBe("1 second");
    expect(spokenClock(3600)).toBe("1 hour 0 minutes 0 seconds");
  });
});

describe("groupTracks", () => {
  it("groups by language across video parts", () => {
    const tracks = groupTracks([
      { clipPosition: 0, language: "en", label: "English", cues },
      { clipPosition: 1, language: "EN", label: "English", cues: [cues[0]] },
      { clipPosition: 0, language: "es", label: "Español", cues: [cues[1]] },
      { clipPosition: 0, language: "en", label: "Duplicate", cues: [] },
    ]);
    expect(tracks.map((t) => t.label)).toEqual(["English", "Español"]);
    expect(Object.keys(tracks[0].clips)).toEqual(["0", "1"]);
    expect(tracks[0].clips[0]).toHaveLength(3);
  });
});
