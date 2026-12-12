import { describe, expect, it } from "vitest";
import { buildLessonFile, lessonFileName, parseLessonFile } from "./transfer";

const source = {
  title: "Soil horizons",
  description: "",
  settings: { allowRetakes: true },
  clips: [
    {
      id: "a",
      provider: "YOUTUBE" as const,
      videoRef: "x1SgmFa0r04",
      title: "",
      durationSec: 600,
      startSec: 0,
      endSec: null,
      skipSegments: [],
      captions: [],
    },
    {
      id: "b",
      provider: "VIMEO" as const,
      videoRef: "123456",
      title: "Part two",
      durationSec: null,
      startSec: 5,
      endSec: 90,
      skipSegments: [{ startSec: 10, endSec: 20 }],
      captions: [{ language: "en", label: "English", cues: [{ startSec: 0, endSec: 2, text: "Hello" }] }],
    },
  ],
  interactions: [
    {
      clipId: "b",
      timeSec: 30,
      type: "MULTIPLE_CHOICE" as const,
      prompt: "<p>Pick one</p>",
      config: {
        choices: [
          { id: "a", html: "<p>A</p>", correct: true },
          { id: "b", html: "<p>B</p>", correct: false },
        ],
      },
      points: 1,
      maxAttempts: 1,
      feedback: {},
      jump: {},
    },
    {
      clipId: "gone",
      timeSec: 1,
      type: "REFLECTIVE_PAUSE" as const,
      prompt: "<p>x</p>",
      config: {},
      points: 0,
      maxAttempts: 1,
      feedback: {},
      jump: {},
    },
  ],
};

describe("lesson file", () => {
  it("round-trips content and names clips by position, never by row ID", () => {
    const file = buildLessonFile(source, new Date("2026-12-12T00:00:00Z"));
    const text = JSON.stringify(file);
    expect(text).not.toContain("clipA");
    expect(file.lesson.interactions).toHaveLength(1);
    expect(file.lesson.interactions[0].clip).toBe(1);
    expect(file.lesson.clips[0].watchUrl).toBe("https://www.youtube.com/watch?v=x1SgmFa0r04");
    const back = parseLessonFile(text);
    expect(back.ok).toBe(true);
    if (back.ok) {
      expect(back.file.lesson.title).toBe("Soil horizons");
      expect(back.file.lesson.clips[1].captions[0].cues[0].text).toBe("Hello");
    }
  });

  it("holds no learner fields", () => {
    const text = JSON.stringify(buildLessonFile(source, new Date()));
    expect(text).not.toMatch(/learner|email|shareSlug|copyToken/i);
  });

  it("refuses other files with a message that says what to do", () => {
    expect(parseLessonFile("not json")).toMatchObject({
      ok: false,
      error: expect.stringContaining("Export"),
    });
    expect(parseLessonFile('{"app":"Switchback","backupVersion":1}')).toMatchObject({
      ok: false,
      error: expect.stringContaining("full backup"),
    });
    expect(parseLessonFile('{"kind":"switchback-lesson","version":2,"lesson":{}}')).toMatchObject({
      ok: false,
      error: expect.stringContaining("newer"),
    });
    expect(parseLessonFile('{"kind":"switchback-lesson","version":1,"lesson":{"title":""}}')).toMatchObject({
      ok: false,
      error: expect.stringContaining("damaged"),
    });
  });

  it("refuses a question that points at a missing video", () => {
    const file = buildLessonFile(source, new Date());
    file.lesson.interactions[0].clip = 5;
    expect(parseLessonFile(JSON.stringify(file))).toMatchObject({ ok: false });
  });

  it("makes a safe file name", () => {
    expect(lessonFileName("A year of CO₂: part 1/2")).toBe("a-year-of-co2-part-1-2.switchback.json");
    expect(lessonFileName("../../")).toBe("lesson.switchback.json");
  });
});
