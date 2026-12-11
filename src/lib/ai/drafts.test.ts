import { describe, expect, it } from "vitest";
import { parseInteractionConfig } from "@/lib/interactions/schema";
import {
  clock,
  draftPrompt,
  extractJson,
  MAX_TRANSCRIPT_CHARS,
  parseDrafts,
  parseStoredDrafts,
  parseTime,
  promptText,
  toInteractionDraft,
  transcriptLines,
  type DraftClip,
} from "./drafts";

const cue = (startSec: number, text: string) => ({ startSec, endSec: startSec + 4, text });

const clip: DraftClip = {
  id: "clip1",
  position: 0,
  startSec: 10,
  endSec: 200,
  durationSec: 300,
  cues: [
    cue(0, "Before the trim."),
    cue(12, "Plants make food."),
    cue(20, "They use light."),
    cue(50, "Water matters too."),
    cue(250, "After the trim."),
  ],
};
const second: DraftClip = {
  id: "clip2",
  position: 1,
  startSec: 0,
  endSec: null,
  durationSec: null,
  cues: [cue(5, "Second video.")],
};

let n = 0;
const context = {
  clips: [clip, second],
  allowed: ["MULTIPLE_CHOICE", "CHECK_ALL", "FILL_BLANK", "FREE_RESPONSE"] as const,
  source: "paste" as const,
  newId: () => `d${++n}`,
};

const mc = (extra: object = {}) => ({
  video: 1,
  time: "0:30",
  type: "multiple_choice",
  question: "What do plants make?",
  choices: [
    { text: "Food", correct: true },
    { text: "Rocks", correct: false, feedback: "Plants are alive." },
  ],
  explanation: "The video says plants make food.",
  ...extra,
});

describe("transcriptLines", () => {
  it("groups cues into timestamped lines and leaves out captions outside the trim", () => {
    const text = transcriptLines([clip, second]);
    expect(text).toContain("VIDEO 1 (plays from 0:10 to 3:20)");
    expect(text).toContain("[0:12] Plants make food. They use light.");
    expect(text).toContain("[0:50] Water matters too.");
    expect(text).not.toContain("Before the trim");
    expect(text).not.toContain("After the trim");
    expect(text).toContain("VIDEO 2 (plays from 0:00)");
  });
  it("is empty when no captions exist", () => {
    expect(transcriptLines([{ ...clip, cues: [] }])).toBe("");
  });
});

describe("draftPrompt", () => {
  const options = { count: 3, types: ["MULTIPLE_CHOICE" as const, "FREE_RESPONSE" as const], focus: "light" };
  it("holds the transcript, the count, the chosen types and the existing questions", () => {
    const result = draftPrompt({
      title: "Photosynthesis",
      clips: [clip],
      options,
      existing: [{ clipId: "clip1", timeSec: 65, prompt: "Old question" }],
    });
    if (!result.ok) throw new Error(result.error);
    const text = promptText(result.data);
    expect(text).toContain("Write 3 questions");
    expect(text).toContain('"multiple_choice"');
    expect(text).toContain('"free_response"');
    expect(text).not.toContain('"check_all"');
    expect(text).toContain("focus on: light");
    expect(text).toContain("Video 1 at 1:05: Old question");
    expect(text).toContain("[0:12] Plants make food.");
  });
  it("refuses a lesson with no captions", () => {
    const result = draftPrompt({ title: "x", clips: [{ ...clip, cues: [] }], options, existing: [] });
    expect(result.ok).toBe(false);
  });
  it("refuses a transcript over the cap and never cuts it short", () => {
    const cues = Array.from({ length: 200 }, (_, i) => cue(i, "w".repeat(MAX_TRANSCRIPT_CHARS / 150)));
    const long = { ...clip, startSec: 0, endSec: null, cues };
    const result = draftPrompt({ title: "x", clips: [long], options, existing: [] });
    expect(result).toMatchObject({ ok: false });
  });
});

describe("parseTime and clock", () => {
  it("reads the common shapes", () => {
    expect(parseTime("2:35")).toBe(155);
    expect(parseTime("1:02:35")).toBe(3755);
    expect(parseTime("[0:30]")).toBe(30);
    expect(parseTime(42)).toBe(42);
    expect(parseTime("42")).toBe(42);
    expect(parseTime("soon")).toBeNull();
    expect(parseTime(-1)).toBeNull();
    expect(clock(3755)).toBe("1:02:35");
  });
});

describe("extractJson", () => {
  it("reads JSON inside a code fence with words around it", () => {
    expect(extractJson('Here you go:\n```json\n{"questions": []}\n```\nEnjoy.')).toEqual({ questions: [] });
  });
  it("gives undefined for text with no JSON", () => {
    expect(extractJson("no questions here")).toBeUndefined();
  });
});

describe("parseDrafts", () => {
  it("builds a valid multiple choice draft with escaped text", () => {
    const answer = JSON.stringify({ questions: [mc({ question: "Is 1 < 2 <script>alert(1)</script>?" })] });
    const result = parseDrafts(answer, context);
    if (!result.ok) throw new Error(result.error);
    const [draft] = result.data.drafts;
    expect(draft).toMatchObject({
      clipId: "clip1",
      timeSec: 30,
      type: "MULTIPLE_CHOICE",
      points: 1,
      source: "paste",
    });
    expect(draft.prompt).not.toContain("<script>");
    expect(draft.prompt).toContain("&lt;script&gt;");
    const config = parseInteractionConfig("MULTIPLE_CHOICE", draft.config);
    expect(config.choices.map((c) => [c.id, c.correct])).toEqual([
      ["a", true],
      ["b", false],
    ]);
    expect(config.choices[1].feedback).toContain("Plants are alive.");
    expect(toInteractionDraft(draft).feedback.general).toContain("plants make food");
  });

  it("builds check all, fill blank and free response drafts", () => {
    const answer = JSON.stringify({
      questions: [
        mc({
          type: "check_all",
          choices: [{ text: "A", correct: true }, { text: "B", correct: true }, { text: "C" }],
        }),
        {
          video: 1,
          time: 60,
          type: "fill_blank",
          question: "Complete it.",
          sentence: "Plants take in [carbon dioxide|CO2].",
        },
        { video: 2, time: "0:08", type: "Free Response", question: "Explain why.", rubric: "Names light." },
      ],
    });
    const result = parseDrafts(answer, context);
    if (!result.ok) throw new Error(result.error);
    expect(result.data.dropped).toEqual([]);
    const [checkAll, blank, free] = result.data.drafts;
    expect(parseInteractionConfig("CHECK_ALL", checkAll.config).choices).toHaveLength(3);
    const fb = parseInteractionConfig("FILL_BLANK", blank.config);
    expect(fb.text).toBe("Plants take in {{b1}}.");
    expect(fb.blanks[0].accepted).toEqual(["carbon dioxide", "CO2"]);
    expect(free).toMatchObject({ clipId: "clip2", timeSec: 8, points: 3 });
  });

  it("drops bad items with a reason and keeps the good ones", () => {
    const answer = JSON.stringify({
      questions: [
        mc(),
        mc({
          choices: [
            { text: "A", correct: true },
            { text: "B", correct: true },
          ],
        }),
        mc({ time: "4:10" }),
        mc({ video: 7 }),
        mc({ type: "poll" }),
        mc({ time: "later" }),
        { type: "fill_blank", time: "0:40", sentence: "No blanks here." },
        "nonsense",
      ],
    });
    const result = parseDrafts(answer, context);
    if (!result.ok) throw new Error(result.error);
    expect(result.data.drafts).toHaveLength(1);
    expect(result.data.dropped).toHaveLength(7);
    expect(result.data.dropped.join(" ")).toContain("outside the part of the video");
  });

  it("drops a type the instructor did not choose", () => {
    const result = parseDrafts(JSON.stringify([mc(), mc({ type: "free_response" })]), {
      ...context,
      allowed: ["MULTIPLE_CHOICE"],
    });
    if (!result.ok) throw new Error(result.error);
    expect(result.data.drafts).toHaveLength(1);
    expect(result.data.dropped[0]).toContain("Free Response");
  });

  it("fails with a plain message on empty text, prose and all-bad answers", () => {
    expect(parseDrafts("  ", context).ok).toBe(false);
    expect(parseDrafts("Sorry, no.", context).ok).toBe(false);
    expect(parseDrafts(JSON.stringify({ questions: [mc({ video: 9 })] }), context).ok).toBe(false);
  });

  it("honors the limit", () => {
    const result = parseDrafts(JSON.stringify({ questions: [mc(), mc(), mc()] }), { ...context, limit: 2 });
    if (!result.ok) throw new Error(result.error);
    expect(result.data.drafts).toHaveLength(2);
    expect(result.data.dropped).toHaveLength(1);
  });
});

describe("parseStoredDrafts", () => {
  it("reads bad stored data as an empty list", () => {
    expect(parseStoredDrafts(null)).toEqual([]);
    expect(parseStoredDrafts([{ id: 1 }])).toEqual([]);
  });
  it("skips one bad entry and keeps the rest", () => {
    const result = parseDrafts(JSON.stringify([mc(), mc()]), context);
    if (!result.ok) throw new Error(result.error);
    const [good, other] = result.data.drafts;
    const kept = parseStoredDrafts([good, { ...other, config: { choices: [] } }, { id: 1 }]);
    expect(kept.map((d) => d.id)).toEqual([good.id]);
  });
  it("reads the video number from loose text", () => {
    const answer = JSON.stringify([mc({ video: "VIDEO 2 (plays from 0:00)", time: "0:05" })]);
    const result = parseDrafts(answer, context);
    if (!result.ok) throw new Error(result.error);
    expect(result.data.drafts[0].clipId).toBe("clip2");
  });
});
