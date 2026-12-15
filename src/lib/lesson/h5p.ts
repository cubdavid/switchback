import { validateInteraction } from "@/lib/editor/validate";
import { parseVideoUrl } from "@/lib/video-url";
import { LESSON_FILE_KIND, LESSON_FILE_VERSION, type LessonFile } from "./transfer";

// Turns an H5P Interactive Video into a Switchback lesson file. H5P is a different product with
// its own format, so this is a translation: what has a match comes over, and everything else is
// listed in `skipped` so the instructor knows what to rebuild. The result goes through the same
// import checks as any lesson file. Framework-free and unit tested.

/** The two JSON files the browser pulls out of the .h5p archive. */
export const H5P_FILES = ["h5p.json", "content/content.json"] as const;
export const H5P_UPLOAD_KIND = "h5p-upload";
/** Unpacked size limit for each of those files. */
export const MAX_H5P_JSON_BYTES = 1_500_000;

type Interaction = LessonFile["lesson"]["interactions"][number];
export type H5pResult = { ok: true; file: LessonFile; skipped: string[] } | { ok: false; error: string };

type Bag = Record<string, unknown>;
const bag = (value: unknown): Bag => (typeof value === "object" && value !== null ? (value as Bag) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
/** One field of an H5P file. Longer text is cut, which also bounds the work per field. */
const MAX_FIELD = 20_000;
const str = (value: unknown): string => (typeof value === "string" ? value.slice(0, MAX_FIELD) : "");
const num = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : Number.parseFloat(str(value)) || 0;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  deg: "°",
  eacute: "é",
  egrave: "è",
  aacute: "á",
  agrave: "à",
  iacute: "í",
  oacute: "ó",
  uacute: "ú",
  ntilde: "ñ",
  uuml: "ü",
  ouml: "ö",
  auml: "ä",
  ccedil: "ç",
  szlig: "ß",
};
function entity(whole: string, name: string): string {
  if (name[0] !== "#") return ENTITIES[name] ?? whole;
  const code =
    name[1] === "x" || name[1] === "X" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
  return Number.isInteger(code) && code > 31 && code < 0x110000 ? String.fromCodePoint(code) : whole;
}
/** HTML to plain text, for fields Switchback keeps as text. Each pattern runs in linear time. */
export function plain(html: string): string {
  return html
    .slice(0, MAX_FIELD)
    .replace(/<\/(p|div|li|h[1-6])>|<br\s*\/?>/gi, "\n")
    .replace(/<[^<>]*>/g, "")
    .replace(/&(#x?[0-9a-fA-F]{1,6}|[a-zA-Z]{2,8});/g, entity)
    .split("\n")
    .map((line) => line.replace(/[ \t\r\f\v]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const paragraph = (text: string) => `<p>${escape(text)}</p>`;
/** H5P stores rich text as HTML. Empty markup counts as nothing. */
const rich = (value: unknown): string => {
  // A picture stored inside the H5P file has a relative address and cannot come over.
  const html = str(value)
    .replace(/<img\b[^<>]*>/gi, (tag) => (/\ssrc\s*=\s*["']https:\/\//i.test(tag) ? tag : ""))
    .trim();
  return plain(html) || /<img|<a /i.test(html) ? html : "";
};
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

type Made = Pick<Interaction, "type" | "prompt" | "config" | "points" | "maxAttempts" | "feedback">;
const base = { feedback: {} as Interaction["feedback"] };
const attempts = (behaviour: Bag): number | null => (behaviour.enableRetry === false ? 1 : null);

function multiChoice(params: Bag): Made[] | string {
  const answers = list(params.answers)
    .map(bag)
    .filter((a) => rich(a.text))
    .slice(0, 10);
  if (answers.length < 2) return "it has fewer than two answers";
  const right = answers.filter((a) => a.correct === true).length;
  if (right === 0) return "no answer is marked correct";
  const behaviour = bag(params.behaviour);
  const single = right === 1 && behaviour.type !== "multi" && behaviour.singleAnswer !== false;
  return [
    {
      ...base,
      type: single ? "MULTIPLE_CHOICE" : "CHECK_ALL",
      prompt: rich(params.question),
      config: {
        choices: answers.map((a, i) => ({
          id: `c${i + 1}`,
          html: rich(a.text),
          correct: a.correct === true,
          feedback: rich(bag(a.tipsAndFeedback).chosenFeedback) || undefined,
        })),
        shuffle: behaviour.randomAnswers === true,
        ...(single ? {} : { partialCredit: true }),
      },
      points: 1,
      maxAttempts: attempts(behaviour),
    },
  ];
}

/** A Single Choice Set is several quick questions. In H5P the first answer is the right one. */
function singleChoiceSet(params: Bag): Made[] | string {
  const made = list(params.choices)
    .map(bag)
    .flatMap((choice): Made[] => {
      const every = list(choice.answers).map(rich);
      // The first answer is the right one. Without it there is no way to know which is right.
      if (!every[0]) return [];
      const answers = every.filter(Boolean).slice(0, 10);
      if (!rich(choice.question) || answers.length < 2) return [];
      return [
        {
          ...base,
          type: "MULTIPLE_CHOICE",
          prompt: rich(choice.question),
          config: {
            choices: answers.map((html, i) => ({ id: `c${i + 1}`, html, correct: i === 0 })),
            // The right answer is first in the file, so the order must change for learners.
            shuffle: true,
          },
          points: 1,
          maxAttempts: attempts(bag(params.behaviour)),
        },
      ];
    });
  return made.length > 0 ? made : "it has no complete question";
}

function trueFalse(params: Bag): Made[] | string {
  const l10n = bag(params.l10n);
  const answer = str(params.correct) === "true";
  const behaviour = bag(params.behaviour);
  return [
    {
      type: "MULTIPLE_CHOICE",
      prompt: rich(params.question),
      config: {
        choices: [
          { id: "true", html: paragraph(plain(str(l10n.trueText)) || "True"), correct: answer },
          { id: "false", html: paragraph(plain(str(l10n.falseText)) || "False"), correct: !answer },
        ],
        shuffle: false,
      },
      points: 1,
      maxAttempts: attempts(behaviour),
      feedback: {
        correct: rich(behaviour.feedbackOnCorrect)
          ? paragraph(plain(str(behaviour.feedbackOnCorrect)))
          : undefined,
        incorrect: rich(behaviour.feedbackOnWrong)
          ? paragraph(plain(str(behaviour.feedbackOnWrong)))
          : undefined,
      },
    },
  ];
}

/** H5P marks a blank with stars: "Oslo is in *Norway/Norge:a tip*." */
function blanks(params: Bag): Made[] | string {
  const source = list(params.questions)
    .slice(0, 50)
    .map((q) => plain(str(q)))
    .filter(Boolean)
    .join("\n")
    // Switchback's editor reads [square brackets] as blanks and {{braces}} as placeholders.
    .replace(/[[{]/g, "(")
    .replace(/[\]}]/g, ")");
  // Every starred answer must become a blank. One left in the sentence would show the answer.
  const starred = source.match(/\*[^*]+\*/g) ?? [];
  if (starred.length > 20) return "it has more than 20 blanks";
  const found: { id: string; accepted: string[]; caseSensitive: boolean }[] = [];
  const caseSensitive = bag(params.behaviour).caseSensitive === true;
  const text = source.replace(/\*([^*]+)\*/g, (_, inner: string) => {
    const accepted = inner
      .split(":")[0]
      .split("/")
      .map((a) => a.trim().slice(0, 200))
      .filter(Boolean)
      .slice(0, 20);
    if (accepted.length === 0) return "";
    const id = `b${found.length + 1}`;
    found.push({ id, accepted, caseSensitive });
    return `{{${id}}}`;
  });
  if (found.length === 0) return "it has no blanks";
  return [
    {
      ...base,
      type: "FILL_BLANK",
      prompt: rich(params.text) || paragraph("Fill in the missing words."),
      config: { text, blanks: found, partialCredit: true },
      points: 1,
      maxAttempts: attempts(bag(params.behaviour)),
    },
  ];
}

const freeText = (question: unknown): Made[] | string =>
  rich(question)
    ? [{ ...base, type: "FREE_RESPONSE", prompt: rich(question), config: {}, points: 0, maxAttempts: 1 }]
    : "it has no question text";

const pause = (html: string): Made[] | string =>
  html
    ? [{ ...base, type: "REFLECTIVE_PAUSE", prompt: html, config: {}, points: 0, maxAttempts: null }]
    : "it is empty";

function link(params: Bag): Made[] | string {
  const widget = bag(params.linkWidget);
  const url = `${str(widget.protocol)}${str(widget.url)}`.trim();
  if (!/^https:\/\/\S+$/i.test(url)) return "its address does not start with https://";
  const title = plain(str(params.title)) || url;
  return pause(`<p><a href="${escape(url).replace(/"/g, "&quot;")}">${escape(title)}</a></p>`);
}

/** What each H5P activity becomes. A text answer says why it was left out. */
function convert(library: string, params: Bag): Made[] | string {
  switch (library) {
    case "H5P.MultiChoice":
      return multiChoice(params);
    case "H5P.SingleChoiceSet":
      return singleChoiceSet(params);
    case "H5P.TrueFalse":
      return trueFalse(params);
    case "H5P.Blanks":
      return blanks(params);
    case "H5P.FreeTextQuestion":
      return freeText(params.question);
    case "H5P.Essay":
      return freeText(params.taskDescription);
    case "H5P.Text":
    case "H5P.AdvancedText":
      return pause(rich(params.text));
    case "H5P.Link":
      return link(params);
    default:
      return "Switchback has no matching question type";
  }
}

const MAX_INTERACTIONS = 200;
/** How many H5P items are looked at. A real video has a few dozen. */
const MAX_ITEMS = 500;
const ONE_CLIP = [{ id: "clip-0", position: 0, startSec: 0, endSec: null, durationSec: null }];

/** `h5p` and `content` are the parsed h5p.json and content/content.json. */
export function h5pToLessonFile(h5p: unknown, content: unknown): H5pResult {
  const main = str(bag(h5p).mainLibrary);
  if (main !== "H5P.InteractiveVideo") {
    const name = main ? main.replace(/^H5P\./, "") : "an unknown type";
    return {
      ok: false,
      error: `This H5P file is ${name}. Switchback imports the Interactive Video type only.`,
    };
  }
  const root = bag(bag(content).interactiveVideo);
  const video = bag(root.video);
  const source = bag(list(video.files)[0]);
  const ref = parseVideoUrl(str(source.path));
  if (!ref) {
    return {
      ok: false,
      error:
        "The video in this H5P file is not on YouTube or Vimeo. Put the video on YouTube or Vimeo, set that address in H5P, download the file again and import it.",
    };
  }

  const skipped: string[] = [];
  const interactions: Interaction[] = [];
  const every = list(bag(root.assets).interactions);
  if (every.length > MAX_ITEMS) skipped.push(`Everything after the first ${MAX_ITEMS} items.`);
  for (const item of every.slice(0, MAX_ITEMS).map(bag)) {
    const action = bag(item.action);
    const library = str(action.library).split(" ")[0];
    const timeSec = Math.max(0, Math.round(num(bag(item.duration).from) * 10) / 10);
    const name =
      plain(str(bag(action.metadata).title)) ||
      plain(str(item.libraryTitle)) ||
      library.replace(/^H5P\./, "");
    const made = convert(library, bag(action.params));
    if (typeof made === "string") {
      skipped.push(`${name} at ${clock(timeSec)}: ${made}.`);
      continue;
    }
    for (const one of made) {
      const draft = { ...one, timeSec, jump: {} };
      // The editor's own check, one item at a time, so one bad item does not stop the import.
      const checked = validateInteraction({ ...draft, clipId: "clip-0" }, { clips: ONE_CLIP });
      if (!checked.ok) {
        skipped.push(`${name} at ${clock(timeSec)}: ${checked.error}`);
      } else if (interactions.length >= MAX_INTERACTIONS) {
        skipped.push(`${name} at ${clock(timeSec)}: a lesson holds ${MAX_INTERACTIONS} questions at most.`);
      } else {
        interactions.push({ ...draft, clip: 0 });
        const adaptivity = bag(item.adaptivity);
        if (num(bag(adaptivity.correct).seekTo) > 0 || num(bag(adaptivity.wrong).seekTo) > 0) {
          skipped.push(
            `${name} at ${clock(timeSec)}: the question came over, its jump to another time did not.`,
          );
        }
      }
    }
  }
  if (
    bag(bag(root.summary).task).library &&
    list(bag(bag(bag(root.summary).task).params).summaries).length > 0
  ) {
    skipped.push("The summary task at the end: Switchback has no matching question type.");
  }
  interactions.sort((a, b) => a.timeSec - b.timeSec);

  const title =
    plain(str(bag(h5p).title)) || plain(str(bag(video.startScreenOptions).title)) || "Imported H5P video";
  return {
    ok: true,
    skipped,
    file: {
      kind: LESSON_FILE_KIND,
      version: LESSON_FILE_VERSION,
      lesson: {
        title: title.slice(0, 200),
        description: plain(str(bag(video.startScreenOptions).shortStartDescription)).slice(0, 2000),
        settings: {},
        clips: [
          {
            ...ref,
            title: "",
            startSec: 0,
            endSec: null,
            durationSec: null,
            skipSegments: [],
            captions: [],
          },
        ],
        interactions,
      },
    },
  };
}
