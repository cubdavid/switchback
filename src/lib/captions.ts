import { z } from "zod";

// Caption files (.vtt and .srt) become a list of timed cues. The same cues feed the caption
// display, the searchable transcript (Stage 9) and AI question drafts (Stage 8).

export const cueSchema = z.object({
  startSec: z.number().min(0),
  endSec: z.number().min(0),
  text: z.string().min(1).max(2000),
});
export type Cue = z.infer<typeof cueSchema>;
export const cuesSchema = z.array(cueSchema).max(20000);

export const MAX_CAPTION_FILE_BYTES = 2 * 1024 * 1024;

const TIME = String.raw`(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})`;
const TIMING = new RegExp(String.raw`^\s*${TIME}\s+-->\s+${TIME}`);

function seconds(h: string | undefined, m: string, s: string, ms: string): number {
  return Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, "0")) / 1000;
}

/** Removes caption markup (<i>, <v Speaker>, <00:01.000>, {\an8}) and decodes a few entities. */
export function cleanText(text: string): string {
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/\{\\[^}]*\}/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/**
 * Parses WebVTT or SubRip text. Both formats share the "start --> end" timing line, so one
 * parser reads both. Throws an Error with a plain message when no cues are found.
 */
export function parseCaptions(source: string): Cue[] {
  const lines = source
    .replace(/^﻿/, "")
    .replace(/\u0000/g, "")
    .split(/\r\n|\r|\n/);
  const cues: Cue[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    // NOTE, STYLE and REGION blocks run to the next blank line.
    if (/^(NOTE|STYLE|REGION)\b/.test(line)) {
      while (i < lines.length && lines[i].trim() !== "") i++;
      continue;
    }
    const match = TIMING.exec(line);
    if (!match) {
      i++;
      continue;
    }
    const startSec = seconds(match[1], match[2], match[3], match[4]);
    const endSec = seconds(match[5], match[6], match[7], match[8]);
    const text: string[] = [];
    i++;
    while (i < lines.length && lines[i].trim() !== "" && !TIMING.test(lines[i])) {
      text.push(lines[i]);
      i++;
    }
    const cleaned = cleanText(text.join("\n")).slice(0, 2000);
    if (cleaned && endSec > startSec) cues.push({ startSec, endSec, text: cleaned });
  }
  if (cues.length === 0) {
    throw new Error("No captions found. Upload a .vtt or .srt file with timed lines.");
  }
  return cues.sort((a, b) => a.startSec - b.startSec);
}

/** Plain transcript text, one cue per line. */
export function transcriptText(cues: Cue[]): string {
  return cues.map((c) => c.text.replace(/\n/g, " ")).join("\n");
}
