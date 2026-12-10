import { describe, expect, it } from "vitest";
import { type ClipBounds, validateClip, validateInteraction } from "./validate";

const clips: ClipBounds[] = [
  { id: "c1", position: 0, startSec: 10, endSec: 100, durationSec: 200 },
  { id: "c2", position: 1, startSec: 0, endSec: null, durationSec: 60 },
];
const base = {
  clipId: "c1",
  timeSec: 30,
  prompt: "<p>What is $x^2$?</p>",
  points: 2,
  maxAttempts: 3,
  feedback: {},
  jump: {},
};
const mc = (over: Record<string, unknown> = {}) => ({
  ...base,
  type: "MULTIPLE_CHOICE",
  config: {
    choices: [
      { id: "a", html: "<p>One</p>", correct: true },
      { id: "b", html: "<p>Two</p>", correct: false },
    ],
    shuffle: false,
  },
  ...over,
});
const check = (raw: unknown, appHost?: string) => validateInteraction(raw, { clips, appHost });
const errorOf = (raw: unknown, appHost?: string) => {
  const r = check(raw, appHost);
  return r.ok ? null : r.error;
};

describe("validateInteraction", () => {
  it("accepts a complete multiple choice question", () => {
    const r = check(mc());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.points).toBe(2);
      expect(r.data.maxAttempts).toBe(3);
      expect(r.data.feedback).toBeNull();
      expect(r.data.jump).toBeNull();
    }
  });

  it("strips scripts and event handlers from every rich text field", () => {
    const r = check(
      mc({
        prompt: '<p onclick="x()">Hi<script>alert(1)</script></p>',
        config: {
          choices: [
            {
              id: "a",
              html: '<img src="https://e.org/a.png" onerror="x()" alt="A">',
              correct: true,
              feedback: "<b>ok</b><script>1</script>",
            },
            { id: "b", html: "Two", correct: false },
          ],
        },
        feedback: { correct: '<a href="javascript:alert(1)">x</a>' },
      }),
    );
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/script|onerror|onclick|javascript:/);
  });

  it("explains what is missing", () => {
    expect(errorOf(mc({ prompt: "<p> </p>" }))).toMatch(/Write the question/);
    expect(errorOf(mc({ config: { choices: [{ id: "a", html: "A", correct: true }] } }))).toMatch(
      /two choices/,
    );
    expect(
      errorOf(
        mc({
          config: {
            choices: [
              { id: "a", html: "A", correct: true },
              { id: "b", html: "<p></p>", correct: false },
            ],
          },
        }),
      ),
    ).toMatch(/Fill in every choice/);
    expect(
      errorOf(
        mc({
          config: {
            choices: [
              { id: "a", html: "A", correct: true },
              { id: "b", html: "B", correct: true },
            ],
          },
        }),
      ),
    ).toMatch(/exactly one/);
    expect(
      errorOf(
        mc({
          type: "CHECK_ALL",
          config: {
            choices: [
              { id: "a", html: "A", correct: false },
              { id: "b", html: "B", correct: false },
            ],
          },
        }),
      ),
    ).toMatch(/at least one/);
    expect(errorOf(mc({ clipId: "gone" }))).toMatch(/no longer in the lesson/);
    expect(errorOf(mc({ timeSec: 150 }))).toMatch(/past the end/);
  });

  it("checks jumps against real clips and their trimmed range", () => {
    expect(check(mc({ jump: { onCorrect: { clipPosition: 1, timeSec: 30 } } })).ok).toBe(true);
    expect(errorOf(mc({ jump: { onCorrect: { clipPosition: 5, timeSec: 0 } } }))).toMatch(/no longer has/);
    expect(errorOf(mc({ jump: { onIncorrect: { clipPosition: 0, timeSec: 5 } } }))).toMatch(
      /outside the trimmed/,
    );
    const perChoice = mc({
      config: {
        choices: [
          { id: "a", html: "A", correct: true, jumpTo: { clipPosition: 1, timeSec: 999 } },
          { id: "b", html: "B", correct: false },
        ],
      },
    });
    expect(errorOf(perChoice)).toMatch(/outside the trimmed/);
  });

  it("forces zero points and one submission on types with no score", () => {
    const r = check({
      ...base,
      type: "POLL",
      config: {
        choices: [
          { id: "a", html: "A" },
          { id: "b", html: "B" },
        ],
      },
      jump: { onCorrect: { clipPosition: 0, timeSec: 20 } },
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.points).toBe(0);
      expect(r.data.maxAttempts).toBe(1);
      expect(r.data.jump).toBeNull();
    }
  });

  it("keeps free response points and drops correct or incorrect feedback there", () => {
    const r = check({
      ...base,
      type: "FREE_RESPONSE",
      config: { rubric: "<p></p>" },
      feedback: { correct: "x", general: "Thanks" },
    });
    expect(r.ok && r.data.points).toBe(2);
    expect(r.ok && r.data.feedback).toEqual({ general: "Thanks" });
    expect(r.ok && r.data.config).toEqual({});
  });

  it("checks fill in the blank", () => {
    const ok = {
      ...base,
      type: "FILL_BLANK",
      config: {
        text: "A {{b1}}",
        blanks: [{ id: "b1", accepted: ["x"], caseSensitive: false }],
        partialCredit: true,
      },
    };
    expect(check(ok).ok).toBe(true);
    expect(errorOf({ ...ok, config: { text: "No blanks", blanks: [] } })).toMatch(/at least one blank/);
    expect(errorOf({ ...ok, config: { text: "A {{b1}}", blanks: [{ id: "b1", accepted: [] }] } })).toMatch(
      /accepted answer/,
    );
  });

  it("checks web embeds and refuses this site's own pages", () => {
    const embed = (url: string) => ({ ...base, type: "WEB_EMBED", config: { url, title: "Map" } });
    expect(check(embed("https://example.org/map")).ok).toBe(true);
    expect(errorOf(embed("http://example.org/map"))).toMatch(/https/);
    expect(errorOf(embed("https://localhost/x"))).toMatch(/public web address/);
    expect(errorOf(embed("https://switchback.example/l/demo"), "switchback.example")).toMatch(
      /cannot be embedded/,
    );
    expect(
      errorOf({ ...base, type: "WEB_EMBED", config: { url: "https://example.org", title: " " } }),
    ).toMatch(/title/);
  });

  it("handles the reflective pause image", () => {
    const pause = (config: unknown) => check({ ...base, type: "REFLECTIVE_PAUSE", config });
    expect(pause({}).ok).toBe(true);
    const withImage = pause({ imageUrl: " https://example.org/a.png ", imageAlt: " A chart " });
    expect(withImage.ok && withImage.data.config).toEqual({
      imageUrl: "https://example.org/a.png",
      imageAlt: "A chart",
    });
    expect(pause({ imageUrl: "http://example.org/a.png" }).ok).toBe(false);
    const cleared = pause({ imageUrl: "", imageAlt: "left over" });
    expect(cleared.ok && cleared.data.config).toEqual({});
  });
});

describe("validateClip", () => {
  const clip = { title: "", startSec: 0, endSec: null, durationSec: 100, skipSegments: [] };
  it("accepts a plain clip and sorts skipped parts", () => {
    const r = validateClip({
      ...clip,
      skipSegments: [
        { startSec: 50, endSec: 60 },
        { startSec: 10, endSec: 20 },
      ],
    });
    expect(r.ok && r.data.skipSegments.map((s) => s.startSec)).toEqual([10, 50]);
  });
  it("refuses impossible trims and skips", () => {
    const error = (over: object) => {
      const r = validateClip({ ...clip, ...over });
      return r.ok ? null : r.error;
    };
    expect(error({ startSec: 50, endSec: 40 })).toMatch(/after the trim start/);
    expect(error({ endSec: 150 })).toMatch(/past the end/);
    expect(error({ startSec: 120 })).toMatch(/past the end/);
    expect(error({ skipSegments: [{ startSec: 30, endSec: 20 }] })).toMatch(/end after it starts/);
    expect(error({ startSec: 10, skipSegments: [{ startSec: 5, endSec: 20 }] })).toMatch(
      /inside the trimmed/,
    );
    expect(error({ startSec: -1 })).toMatch(/Check the trim/);
  });
});
