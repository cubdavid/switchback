// Seeds one demo instructor, folder and lesson with all eight interaction types.
// Safe to re-run: the demo lesson is replaced each time.
import { PrismaClient, type InteractionType, type Prisma } from "@prisma/client";
import {
  DEFAULT_POINTS,
  feedbackSchema,
  jumpSchema,
  parseInteractionConfig,
} from "../src/lib/interactions/schema";
import { poolerSafeUrl } from "../src/lib/db-url";
import { parseLessonSettings } from "../src/lib/lesson/settings";

// The session connection (DIRECT_URL) when there is one: Supabase's transaction pooler rejects
// prepared statements unless the URL carries pgbouncer=true.
const db = new PrismaClient({
  datasourceUrl: process.env.DIRECT_URL || poolerSafeUrl(process.env.DATABASE_URL),
});

// Refuse to touch anything other than a local database unless told otherwise.
const host = new URL(process.env.DATABASE_URL ?? "").hostname;
if (!["localhost", "127.0.0.1"].includes(host) && process.env.SEED_ALLOW_REMOTE !== "1") {
  console.error(`Refusing to seed non-local database host "${host}". Set SEED_ALLOW_REMOTE=1 to override.`);
  process.exit(1);
}

// NASA Goddard: "A Year in the Life of Earth's CO2" (public agency video).
const DEMO_VIDEO = { provider: "YOUTUBE" as const, videoRef: "x1SgmFa0r04" };

type SeedInteraction = {
  timeSec: number;
  type: InteractionType;
  prompt: string;
  config: Prisma.InputJsonObject;
  maxAttempts?: number | null;
  feedback?: Prisma.InputJsonObject;
  jump?: Prisma.InputJsonObject;
};

const interactions: SeedInteraction[] = [
  {
    timeSec: 10,
    type: "POLL",
    prompt: "<p>Before you watch: where do you expect the highest CO<sub>2</sub> concentrations?</p>",
    config: {
      choices: [
        { id: "a", html: "Northern Hemisphere" },
        { id: "b", html: "Southern Hemisphere" },
        { id: "c", html: "About the same in both" },
      ],
      showResults: true,
    },
  },
  {
    timeSec: 35,
    type: "MULTIPLE_CHOICE",
    prompt: "<p>Which process removes the most CO<sub>2</sub> from the air during the northern summer?</p>",
    config: {
      choices: [
        {
          id: "a",
          html: "Photosynthesis by land plants",
          correct: true,
          feedback: "Yes. Growing plants draw CO<sub>2</sub> down each summer.",
        },
        { id: "b", html: "Volcanic eruptions", correct: false, feedback: "Volcanoes add CO<sub>2</sub>." },
        {
          id: "c",
          html: "Burning fossil fuels",
          correct: false,
          feedback: "Burning fuels adds CO<sub>2</sub>.",
        },
        { id: "d", html: "Ocean evaporation", correct: false },
      ],
    },
    maxAttempts: 2,
    feedback: { correct: "Correct.", incorrect: "Not quite. Watch the seasonal change again." },
    jump: { onIncorrect: { clipPosition: 0, timeSec: 15 } },
  },
  {
    timeSec: 60,
    type: "CHECK_ALL",
    prompt: "<p>Select every source of CO<sub>2</sub> shown in the simulation.</p>",
    config: {
      choices: [
        { id: "a", html: "Fossil fuel combustion", correct: true },
        { id: "b", html: "Wildfires and biomass burning", correct: true },
        { id: "c", html: "Photosynthesis", correct: false },
        { id: "d", html: "Respiration by plants and soils", correct: true },
      ],
      partialCredit: true,
    },
    maxAttempts: 2,
  },
  {
    timeSec: 85,
    type: "FILL_BLANK",
    prompt: "<p>Complete the sentence.</p>",
    config: {
      text: "Carbon dioxide is measured in parts per {{unit}}. Plants take in CO2 through {{process}}.",
      blanks: [
        { id: "unit", accepted: ["million"] },
        { id: "process", accepted: ["photosynthesis", "photo synthesis"] },
      ],
      partialCredit: true,
    },
    maxAttempts: 3,
  },
  {
    timeSec: 110,
    type: "REFLECTIVE_PAUSE",
    prompt:
      "<p>Pause and notice: the flux between the land and the air is often written as $F = k\\,(C_a - C_s)$. Which term changes with the seasons?</p>",
    config: {},
  },
  {
    timeSec: 130,
    type: "FREE_RESPONSE",
    prompt:
      "<p>In two or three sentences, explain why CO<sub>2</sub> rises again in the northern autumn.</p>",
    config: {
      rubric:
        "3 points: names reduced photosynthesis, continued respiration or decay, and continued emissions.",
    },
  },
  {
    timeSec: 155,
    type: "DISCUSSION",
    prompt: "<p>What surprised you most in this simulation? Reply to at least one classmate.</p>",
    config: { postBeforeSeeingReplies: true },
  },
  {
    timeSec: 175,
    type: "WEB_EMBED",
    prompt: "<p>Explore current CO<sub>2</sub> measurements from NOAA.</p>",
    config: {
      url: "https://gml.noaa.gov/ccgg/trends/",
      title: "NOAA Global Monitoring Laboratory: Trends in CO2",
    },
  },
];

async function main() {
  const email = (process.env.INSTRUCTOR_EMAILS ?? "instructor@example.com")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const owner = await db.user.upsert({
    where: { email },
    update: {},
    create: { email, name: "Demo Instructor" },
  });

  // Replace only this owner's demo content, and never when learners have worked on it.
  const existing = await db.lesson.findUnique({
    where: { shareSlug: "demo" },
    select: { id: true, ownerId: true, _count: { select: { attempts: true } } },
  });
  if (existing && existing.ownerId !== owner.id) {
    throw new Error('The share slug "demo" belongs to another instructor. Nothing changed.');
  }
  // Deploy builds keep a demo lesson that learners have worked on. Their attempts stay untouched.
  if (existing && existing._count.attempts > 0 && process.env.SEED_KEEP_ATTEMPTED === "1") {
    console.log("The demo lesson has learner attempts. Kept as is.");
    return;
  }
  if (existing && existing._count.attempts > 0 && process.env.SEED_FORCE !== "1") {
    throw new Error("The demo lesson has learner attempts. Set SEED_FORCE=1 to replace the lesson.");
  }
  if (existing) await db.lesson.delete({ where: { id: existing.id } });
  const folder =
    (await db.folder.findFirst({ where: { ownerId: owner.id, name: "Demo", parentId: null } })) ??
    (await db.folder.create({ data: { ownerId: owner.id, name: "Demo" } }));

  const lesson = await db.lesson.create({
    data: {
      ownerId: owner.id,
      folderId: folder.id,
      title: "A year of carbon dioxide",
      description:
        "Watch a NASA simulation of CO2 moving through the atmosphere and work through eight kinds of interaction.",
      mode: "BOTH",
      status: "PUBLISHED",
      shareSlug: "demo",
      settings: parseLessonSettings({ allowSkipAhead: false, allowSpeedChange: true, allowRetakes: true }),
      clips: {
        create: { position: 0, title: "A Year in the Life of Earth's CO2 (NASA Goddard)", ...DEMO_VIDEO },
      },
    },
    include: { clips: true },
  });

  for (const item of interactions) {
    // Validate every JSON column on write. An invalid seed fails loudly.
    const config = parseInteractionConfig(item.type, item.config);
    await db.interaction.create({
      data: {
        lessonId: lesson.id,
        clipId: lesson.clips[0].id,
        timeSec: item.timeSec,
        type: item.type,
        prompt: item.prompt,
        config,
        points: DEFAULT_POINTS[item.type],
        maxAttempts: item.maxAttempts === undefined ? 1 : item.maxAttempts,
        feedback: item.feedback && feedbackSchema.parse(item.feedback),
        jump: item.jump && jumpSchema.parse(item.jump),
      },
    });
  }
  console.log(`Seeded demo lesson for ${email}: /l/demo (${interactions.length} interactions)`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
