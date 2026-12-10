// Lessons for the Playwright tests. Short timings so the stand-in player reaches every
// interaction in seconds. Runs against a local database only, with no override.
import { PrismaClient, type InteractionType, type Prisma } from "@prisma/client";
import { DEFAULT_POINTS, parseInteractionConfig } from "../src/lib/interactions/schema";

const db = new PrismaClient();
const host = new URL(process.env.DATABASE_URL ?? "").hostname;
if (!["localhost", "127.0.0.1"].includes(host)) {
  console.error(`Refusing to seed e2e lessons into non-local database host "${host}".`);
  process.exit(1);
}

type Item = {
  timeSec: number;
  type: InteractionType;
  prompt: string;
  config: Prisma.InputJsonObject;
  maxAttempts?: number;
  feedback?: Prisma.InputJsonObject;
  jump?: Prisma.InputJsonObject;
};

const main: Item[] = [
  {
    timeSec: 1,
    type: "POLL",
    prompt: "<p>Pick a hemisphere.</p>",
    config: {
      choices: [
        { id: "n", html: "North" },
        { id: "s", html: "South" },
      ],
    },
  },
  {
    timeSec: 2,
    type: "MULTIPLE_CHOICE",
    prompt: "<p>Which process removes CO<sub>2</sub>? Flux is $F = k\\,(C_a - C_s)$.</p>",
    config: {
      choices: [
        { id: "a", html: "Photosynthesis", correct: true, feedback: "Plants draw it down." },
        { id: "b", html: "Volcanoes", correct: false, feedback: "Volcanoes add CO2." },
        { id: "c", html: "Combustion", correct: false, feedback: "E2E-SECRET-CHOICE-FEEDBACK" },
      ],
    },
    maxAttempts: 2,
    feedback: { correct: "Well done.", incorrect: "Watch that part again." },
    jump: { onIncorrect: { clipPosition: 0, timeSec: 1.5 } },
  },
  {
    timeSec: 3,
    type: "CHECK_ALL",
    prompt: "<p>Select every source.</p>",
    config: {
      choices: [
        { id: "a", html: "Fossil fuels", correct: true },
        { id: "b", html: "Wildfires", correct: true },
        { id: "c", html: "Photosynthesis", correct: false },
        { id: "d", html: "Respiration", correct: true },
      ],
      partialCredit: true,
    },
  },
  {
    timeSec: 4,
    type: "FILL_BLANK",
    prompt: "<p>Complete the sentence.</p>",
    config: {
      text: "Parts per {{unit}} by {{animal}}.",
      blanks: [
        { id: "unit", accepted: ["million"] },
        { id: "animal", accepted: ["zebrafish"] },
      ],
    },
    maxAttempts: 3,
  },
  { timeSec: 5, type: "REFLECTIVE_PAUSE", prompt: "<p>Pause and notice the seasons.</p>", config: {} },
  {
    timeSec: 6,
    type: "FREE_RESPONSE",
    prompt: "<p>Explain the autumn rise.</p>",
    config: { rubric: "E2E-SECRET-RUBRIC" },
  },
  {
    timeSec: 7,
    type: "DISCUSSION",
    prompt: "<p>What surprised you?</p>",
    config: { postBeforeSeeingReplies: true },
  },
  {
    timeSec: 8,
    type: "WEB_EMBED",
    prompt: "<p>Explore the data.</p>",
    config: { url: "https://example.com/", title: "Example data" },
  },
];

async function createLesson(
  ownerId: string,
  slug: string,
  title: string,
  settings: Prisma.InputJsonObject,
  clips: { durationSec: number; startSec?: number; endSec?: number; items: Item[] }[],
) {
  await db.lesson.deleteMany({ where: { shareSlug: slug } });
  const lesson = await db.lesson.create({
    data: {
      ownerId,
      title,
      status: "PUBLISHED",
      shareSlug: slug,
      settings,
      clips: {
        create: clips.map((c, position) => ({
          position,
          provider: "YOUTUBE" as const,
          videoRef: `clip-${position}`,
          title: `Clip ${position + 1}`,
          durationSec: c.durationSec,
          startSec: c.startSec ?? 0,
          endSec: c.endSec,
        })),
      },
    },
    include: { clips: { orderBy: { position: "asc" } } },
  });
  for (const [index, clip] of clips.entries()) {
    for (const item of clip.items) {
      await db.interaction.create({
        data: {
          lessonId: lesson.id,
          clipId: lesson.clips[index].id,
          timeSec: item.timeSec,
          type: item.type,
          prompt: item.prompt,
          config: parseInteractionConfig(item.type, item.config),
          points: DEFAULT_POINTS[item.type],
          maxAttempts: item.maxAttempts ?? 1,
          feedback: item.feedback,
          jump: item.jump,
        },
      });
    }
  }
}

async function run() {
  const email = (process.env.INSTRUCTOR_EMAILS ?? "instructor@example.com")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const owner = await db.user.upsert({
    where: { email },
    update: {},
    create: { email, name: "Demo Instructor" },
  });

  await createLesson(
    owner.id,
    "e2e",
    "E2E lesson",
    { allowSkipAhead: false, allowSpeedChange: false, allowRetakes: true },
    [{ durationSec: 10, items: main }],
  );

  const branch: Item = {
    timeSec: 1,
    type: "MULTIPLE_CHOICE",
    prompt: "<p>Second clip question.</p>",
    config: {
      choices: [
        { id: "a", html: "Right", correct: true },
        { id: "b", html: "Wrong", correct: false },
      ],
    },
  };
  await createLesson(
    owner.id,
    "e2e-clips",
    "E2E stitched lesson",
    { allowSkipAhead: true, allowRetakes: false },
    [
      { durationSec: 30, startSec: 1, endSec: 2.5, items: [] },
      { durationSec: 3, items: [branch] },
    ],
  );

  await db.lesson.deleteMany({ where: { shareSlug: "e2e-draft" } });
  await db.lesson.create({
    data: { ownerId: owner.id, title: "E2E draft", status: "DRAFT", shareSlug: "e2e-draft" },
  });
  console.log("Seeded e2e lessons: /l/e2e, /l/e2e-clips, /l/e2e-draft");
}

run()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
