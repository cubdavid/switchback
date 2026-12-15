import { describe, expect, it } from "vitest";
import { zipStore } from "@/lib/scorm/package";
import { looksLikeZip, readZipText } from "@/lib/zip-read";
import { h5pToLessonFile, plain } from "./h5p";
import { parseLessonFile } from "./transfer";

const at = (from: number, library: string, params: object, title = "") => ({
  duration: { from, to: from + 10 },
  libraryTitle: title,
  action: { library, params, metadata: { title } },
});

const video = (path: string, interactions: object[], summary?: object) => ({
  interactiveVideo: {
    video: { startScreenOptions: { title: "Start title" }, files: [{ path, mime: "video/YouTube" }] },
    assets: { interactions },
    summary,
  },
});

const MAIN = { title: "Soil &amp; water", mainLibrary: "H5P.InteractiveVideo" };
const YT = "https://www.youtube.com/watch?v=x1SgmFa0r04";

describe("h5pToLessonFile", () => {
  it("refuses other H5P types and names the type", () => {
    const result = h5pToLessonFile({ mainLibrary: "H5P.CoursePresentation" }, {});
    expect(result).toEqual({
      ok: false,
      error: "This H5P file is CoursePresentation. Switchback imports the Interactive Video type only.",
    });
  });

  it("refuses a video stored inside the file", () => {
    const result = h5pToLessonFile(MAIN, video("videos/files-123.mp4", []));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not on YouTube or Vimeo/);
  });

  it("translates each supported type and lists the rest", () => {
    const result = h5pToLessonFile(
      MAIN,
      video(
        YT,
        [
          at(40, "H5P.Blanks 1.14", {
            text: "<p>Complete it.</p>",
            questions: ["<p>Oslo is in *Norway/Norge:a tip*.</p>", "<p>Rain falls *down*.</p>"],
            behaviour: { caseSensitive: true, enableRetry: false },
          }),
          at(10.26, "H5P.MultiChoice 1.16", {
            question: "<p>Pick one</p>",
            answers: [
              { text: "<div>A</div>", correct: true, tipsAndFeedback: { chosenFeedback: "<div>Yes</div>" } },
              { text: "<div>B</div>", correct: false },
            ],
            behaviour: { randomAnswers: true, enableRetry: true },
          }),
          at(20, "H5P.MultiChoice 1.16", {
            question: "<p>Pick two</p>",
            answers: [
              { text: "A", correct: true },
              { text: "B", correct: true },
              { text: "C", correct: false },
            ],
          }),
          at(30, "H5P.SingleChoiceSet 1.11", {
            choices: [
              { question: "<p>Q1</p>", answers: ["<p>right</p>", "<p>wrong</p>"] },
              { question: "<p>Q2</p>", answers: ["<p>right</p>", "<p>wrong</p>"] },
            ],
          }),
          at(35, "H5P.TrueFalse 1.8", {
            question: "<p>Water runs downhill.</p>",
            correct: "true",
            behaviour: { feedbackOnWrong: "Look again" },
          }),
          at(50, "H5P.FreeTextQuestion 1.0", { question: "<p>Explain.</p>" }),
          at(55, "H5P.Text 1.1", { text: "<p>Notice the bank.</p>" }),
          at(60, "H5P.Link 1.3", { title: "USGS", linkWidget: { protocol: "https://", url: "usgs.gov" } }),
          at(70, "H5P.DragQuestion 1.14", {}, "Sort the layers"),
          at(80, "H5P.Text 1.1", { text: "<p> </p>" }, "Empty label"),
        ],
        { task: { library: "H5P.Summary 1.10", params: { summaries: [{}] } } },
      ),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { lesson } = result.file;
    expect(lesson.title).toBe("Soil & water");
    expect(lesson.clips).toHaveLength(1);
    expect(lesson.clips[0]).toMatchObject({ provider: "YOUTUBE", videoRef: "x1SgmFa0r04" });
    expect(lesson.interactions.map((i) => [i.timeSec, i.type])).toEqual([
      [10.3, "MULTIPLE_CHOICE"],
      [20, "CHECK_ALL"],
      [30, "MULTIPLE_CHOICE"],
      [30, "MULTIPLE_CHOICE"],
      [35, "MULTIPLE_CHOICE"],
      [40, "FILL_BLANK"],
      [50, "FREE_RESPONSE"],
      [55, "REFLECTIVE_PAUSE"],
      [60, "REFLECTIVE_PAUSE"],
    ]);
    const [single, , set, , truth, blank, , , link] = lesson.interactions;
    expect(single.config).toMatchObject({
      shuffle: true,
      choices: [
        { id: "c1", correct: true, feedback: "<div>Yes</div>" },
        { id: "c2", correct: false },
      ],
    });
    expect(single.maxAttempts).toBeNull();
    // The first answer of a Single Choice Set is the right one, so the order is shuffled.
    expect(set.config).toMatchObject({ shuffle: true, choices: [{ correct: true }, { correct: false }] });
    expect(truth.config).toMatchObject({ choices: [{ id: "true", correct: true }, { id: "false" }] });
    expect(truth.feedback).toMatchObject({ incorrect: "<p>Look again</p>" });
    expect(blank.config).toEqual({
      text: "Oslo is in {{b1}}.\nRain falls {{b2}}.",
      blanks: [
        { id: "b1", accepted: ["Norway", "Norge"], caseSensitive: true },
        { id: "b2", accepted: ["down"], caseSensitive: true },
      ],
      partialCredit: true,
    });
    expect(blank.maxAttempts).toBe(1);
    expect(link.prompt).toBe('<p><a href="https://usgs.gov">USGS</a></p>');
    expect(result.skipped).toEqual([
      "Sort the layers at 1:10: Switchback has no matching question type.",
      "Empty label at 1:20: it is empty.",
      "The summary task at the end: Switchback has no matching question type.",
    ]);
    // The result is a lesson file the normal import accepts.
    expect(parseLessonFile(JSON.stringify(result.file)).ok).toBe(true);
  });

  it("survives a file with nothing where things should be", () => {
    for (const content of [
      null,
      7,
      "x",
      {},
      { interactiveVideo: { assets: { interactions: [null, 3, {}] } } },
    ]) {
      expect(h5pToLessonFile(MAIN, content).ok).toBe(false);
    }
    const result = h5pToLessonFile(
      MAIN,
      video(YT, [null, 3, {}, at(Number.NaN, "H5P.MultiChoice 1.16", {})] as object[]),
    );
    expect(result.ok && result.file.lesson.interactions).toEqual([]);
    expect(result.ok && result.skipped).toHaveLength(4);
  });

  it("turns HTML into plain text", () => {
    expect(plain("<p>One&nbsp;&amp; two</p><p>three<br>four</p>")).toBe("One & two\nthree\nfour");
    expect(plain("don&#039;t &#x41; caf&eacute; &amp;lt; &bogus;")).toBe("don't A café &lt; &bogus;");
    // Hostile input stays fast.
    const started = Date.now();
    plain("<".repeat(200_000));
    plain("\r".repeat(200_000));
    expect(Date.now() - started).toBeLessThan(500);
  });

  it("never leaves an answer in the sentence a learner sees", () => {
    const many = Array.from({ length: 22 }, (_, i) => `word *answer${i}*`).join(" ");
    const result = h5pToLessonFile(
      MAIN,
      video(YT, [
        at(5, "H5P.Blanks 1.14", { questions: [`<p>${many}</p>`] }, "Too many"),
        at(
          9,
          "H5P.Blanks 1.14",
          { questions: ["<p>An [odd] {{b9}} one *don&#039;t/dont* and *:tip only*.</p>"] },
          "Odd",
        ),
      ]),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.skipped).toEqual(["Too many at 0:05: it has more than 20 blanks."]);
    expect(result.file.lesson.interactions).toHaveLength(1);
    const config = result.file.lesson.interactions[0].config as { text: string };
    expect(config).toEqual({
      text: "An (odd) ((b9)) one {{b1}} and .",
      blanks: [{ id: "b1", accepted: ["don't", "dont"], caseSensitive: false }],
      partialCredit: true,
    });
    expect(config.text).not.toMatch(/answer|dont|tip/);
  });

  it("drops one bad item and keeps the rest", () => {
    const result = h5pToLessonFile(
      MAIN,
      video(YT, [
        at(3, "H5P.MultiChoice 1.16", {
          question: "<p>Fine</p>",
          answers: [
            { text: "A", correct: true },
            { text: "B", correct: false },
          ],
        }),
        at(
          6,
          "H5P.MultiChoice 1.16",
          {
            question: "<p>Pictures only</p>",
            answers: [
              { text: '<img src="images/a.png">', correct: true },
              { text: '<img src="images/b.png">', correct: false },
            ],
          },
          "Pictures",
        ),
        at(
          8,
          "H5P.SingleChoiceSet 1.11",
          { choices: [{ question: "<p>Q</p>", answers: ["", "<p>wrong</p>", "<p>x</p>"] }] },
          "No right answer",
        ),
        at(
          9,
          "H5P.Link 1.3",
          { title: "Old", linkWidget: { protocol: "http://", url: "example.org" } },
          "Old link",
        ),
        {
          ...at(12, "H5P.TrueFalse 1.8", { question: "<p>Jumps</p>", correct: "true" }, "Jumper"),
          adaptivity: { wrong: { seekTo: 4 } },
        },
      ]),
    );
    expect(result.ok && result.file.lesson.interactions.map((i) => i.timeSec)).toEqual([3, 12]);
    expect(result.ok && result.skipped).toEqual([
      "Pictures at 0:06: it has fewer than two answers.",
      "No right answer at 0:08: it has no complete question.",
      "Old link at 0:09: its address does not start with https://.",
      "Jumper at 0:12: the question came over, its jump to another time did not.",
    ]);
  });
});

describe("readZipText", () => {
  const archive = zipStore([
    { name: "h5p.json", text: '{"a":1}' },
    { name: "content/content.json", text: '{"b":"é"}' },
    { name: "H5P.Big/big.js", text: "x".repeat(5000) },
  ]);

  it("reads only the files asked for", async () => {
    expect(looksLikeZip(archive)).toBe(true);
    const result = await readZipText(archive, ["h5p.json", "content/content.json", "missing.json"], 1000);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect([...result.files]).toEqual([
        ["h5p.json", '{"a":1}'],
        ["content/content.json", '{"b":"é"}'],
      ]);
    }
  });

  it("reads compressed files and stops at the size limit", async () => {
    const { deflateRawSync } = await import("node:zlib");
    const text = JSON.stringify({ words: "water ".repeat(2000) });
    const packed = deflateRawSync(Buffer.from(text));
    // Rewrite the stored archive's one entry as a deflated one.
    const stored = zipStore([{ name: "h5p.json", text }]);
    const view = new DataView(stored.buffer);
    const nameLength = view.getUint16(26, true);
    const headerSize = 30 + nameLength;
    const directory = stored.slice(headerSize + text.length);
    const out = new Uint8Array(headerSize + packed.length + directory.length);
    out.set(stored.slice(0, headerSize));
    out.set(packed, headerSize);
    out.set(directory, headerSize + packed.length);
    const fixed = new DataView(out.buffer);
    fixed.setUint16(8, 8, true);
    fixed.setUint32(18, packed.length, true);
    const dir = headerSize + packed.length;
    fixed.setUint16(dir + 10, 8, true);
    fixed.setUint32(dir + 20, packed.length, true);
    fixed.setUint32(dir + directory.length - 22 + 16, dir, true);

    const ok = await readZipText(out, ["h5p.json"], 100_000);
    expect(ok.ok && ok.files.get("h5p.json")).toBe(text);
    const small = await readZipText(out, ["h5p.json"], 500);
    expect(small).toEqual({
      ok: false,
      error: "The file h5p.json inside this package is too large to import.",
    });
    // A lying size in the directory does not get past the limit either.
    fixed.setUint32(dir + 24, 10, true);
    expect((await readZipText(out, ["h5p.json"], 500)).ok).toBe(false);
  });

  it("refuses files that are not zip archives", async () => {
    expect(looksLikeZip(new TextEncoder().encode('{"kind":"switchback-lesson"}'))).toBe(false);
    expect(
      (await readZipText(new TextEncoder().encode("not a zip at all, no directory"), ["a"], 10)).ok,
    ).toBe(false);
    expect((await readZipText(archive.slice(0, 40), ["h5p.json"], 10)).ok).toBe(false);
  });
});
