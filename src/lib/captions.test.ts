import { describe, expect, it } from "vitest";
import { parseCaptions, transcriptText } from "./captions";

const VTT = `WEBVTT

NOTE made for a test
spanning two lines

STYLE
::cue { color: red }

intro
00:00:01.000 --> 00:00:04.500 align:start position:10%
<v Narrator>Carbon dioxide <i>moves</i> &amp; mixes.

00:05.000 --> 00:07.250
Second line
wraps here.
`;

const SRT = `1
00:00:01,000 --> 00:00:04,500
{\\an8}First caption

2
00:01:05,000 --> 00:01:07,000
Second caption
`;

describe("parseCaptions", () => {
  it("reads WebVTT, skipping notes, styles, cue names and markup", () => {
    expect(parseCaptions(VTT)).toEqual([
      { startSec: 1, endSec: 4.5, text: "Carbon dioxide moves & mixes." },
      { startSec: 5, endSec: 7.25, text: "Second line\nwraps here." },
    ]);
  });

  it("reads SubRip", () => {
    expect(parseCaptions(SRT)).toEqual([
      { startSec: 1, endSec: 4.5, text: "First caption" },
      { startSec: 65, endSec: 67, text: "Second caption" },
    ]);
  });

  it("handles Windows line endings, a byte order mark and hours", () => {
    const cues = parseCaptions("﻿WEBVTT\r\n\r\n01:00:00.000 --> 01:00:02.000\r\nLate\r\n");
    expect(cues).toEqual([{ startSec: 3600, endSec: 3602, text: "Late" }]);
  });

  it("drops empty and backwards cues, and sorts by start time", () => {
    const cues = parseCaptions(
      "WEBVTT\n\n00:10.000 --> 00:12.000\nLater\n\n00:05.000 --> 00:04.000\nBackwards\n\n00:01.000 --> 00:02.000\nFirst\n",
    );
    expect(cues.map((c) => c.text)).toEqual(["First", "Later"]);
  });

  it("explains when a file has no captions", () => {
    expect(() => parseCaptions("just some text")).toThrow(/No captions found/);
  });

  it("builds a plain transcript", () => {
    expect(transcriptText(parseCaptions(VTT))).toBe("Carbon dioxide moves & mixes.\nSecond line wraps here.");
  });
});
