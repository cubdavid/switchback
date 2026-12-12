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

/** A Trail with every kind of section, locked to run in order. */
async function seedTrail(ownerId: string) {
  await db.learner.deleteMany({ where: { email: { endsWith: "@trail.test" } } });
  await db.trail.deleteMany({ where: { shareSlug: "e2e-trail" } });
  await db.lesson.deleteMany({ where: { shareSlug: { in: ["e2e-trail-quiz", "e2e-trail-talk"] } } });
  await createLesson(ownerId, "e2e-trail-video", "E2E Trail video", { allowSkipAhead: true }, [
    {
      durationSec: 3,
      items: [
        {
          timeSec: 1,
          type: "MULTIPLE_CHOICE",
          prompt: "<p>Video section question.</p>",
          config: {
            choices: [
              { id: "a", html: "Right", correct: true },
              { id: "b", html: "Wrong", correct: false },
            ],
          },
        },
      ],
    },
  ]);
  const video = await db.lesson.findUniqueOrThrow({ where: { shareSlug: "e2e-trail-video" } });

  const questions = async (slug: string, title: string, items: Omit<Item, "timeSec">[]) => {
    const lesson = await db.lesson.create({
      data: { ownerId, kind: "QUESTIONS", title, shareSlug: slug, settings: { allowRetakes: true } },
    });
    for (const [position, item] of items.entries()) {
      await db.interaction.create({
        data: {
          lessonId: lesson.id,
          timeSec: 0,
          position,
          type: item.type,
          prompt: item.prompt,
          config: parseInteractionConfig(item.type, item.config),
          points: DEFAULT_POINTS[item.type],
          maxAttempts: item.maxAttempts ?? 1,
          feedback: item.feedback,
        },
      });
    }
    return lesson;
  };
  const quiz = await questions("e2e-trail-quiz", "Check your reading", [
    {
      type: "MULTIPLE_CHOICE",
      prompt: "<p>Which zone lines a stream?</p>",
      config: {
        choices: [
          { id: "a", html: "Riparian", correct: true },
          { id: "b", html: "Alpine", correct: false, feedback: "E2E-SECRET-TRAIL-FEEDBACK" },
        ],
      },
      maxAttempts: 2,
    },
    {
      type: "FREE_RESPONSE",
      prompt: "<p>Describe one benefit of stream shade.</p>",
      config: { rubric: "E2E-SECRET-TRAIL-RUBRIC" },
    },
  ]);
  const talk = await questions("e2e-trail-talk", "Share a field note", [
    { type: "DISCUSSION", prompt: "<p>What did you notice outside?</p>", config: {} },
  ]);

  await db.trail.create({
    data: {
      ownerId,
      title: "E2E Trail",
      description: "A short unit on streams.",
      status: "PUBLISHED",
      shareSlug: "e2e-trail",
      settings: { inOrder: true },
      legs: {
        create: [
          {
            position: 0,
            type: "TEXT_PAGE",
            title: "Read first",
            content: { html: "<p>Streams carry water downhill. <strong>Shade keeps them cool.</strong></p>" },
          },
          { position: 1, type: "VIDEO_LESSON", title: "Watch the stream", lessonId: video.id },
          { position: 2, type: "QUIZ", title: "Check your reading", lessonId: quiz.id },
          { position: 3, type: "DISCUSSION", title: "Share a field note", lessonId: talk.id },
        ],
      },
    },
  });
}

/** A lesson with stored learner work, for the gradebook tests. */
async function seedGrades(ownerId: string) {
  await db.learner.deleteMany({ where: { email: { endsWith: "@grades.test" } } });
  await createLesson(ownerId, "e2e-grades", "E2E grades lesson", { allowRetakes: true }, [
    {
      durationSec: 10,
      items: [
        main[1],
        { timeSec: 3, type: "FREE_RESPONSE", prompt: "<p>Explain the autumn rise.</p>", config: {} },
        main[0],
      ],
    },
  ]);
  const lesson = await db.lesson.findUniqueOrThrow({
    where: { shareSlug: "e2e-grades" },
    include: { interactions: true },
  });
  const id = (type: InteractionType) => lesson.interactions.find((i) => i.type === type)!.id;
  const attempt = async (
    name: string,
    email: string,
    startedAt: string,
    completed: boolean,
    score: number,
    answers: { type: InteractionType; answer: Prisma.InputJsonObject; autoScore?: number }[],
  ) => {
    const learner = await db.learner.create({ data: { name, email } });
    await db.attempt.create({
      data: {
        lessonId: lesson.id,
        learnerId: learner.id,
        status: completed ? "COMPLETED" : "IN_PROGRESS",
        startedAt: new Date(startedAt),
        completedAt: completed ? new Date(new Date(startedAt).getTime() + 300_000) : null,
        timeSpentSec: 300,
        score,
        maxScore: 4,
        responses: {
          create: answers.map((a) => ({
            interactionId: id(a.type),
            answer: a.answer,
            autoScore: a.autoScore,
          })),
        },
      },
    });
  };
  await attempt("Ada Lovelace", "ada@grades.test", "2026-11-01T15:00:00Z", true, 1, [
    { type: "MULTIPLE_CHOICE", answer: { choiceId: "a" }, autoScore: 1 },
    { type: "FREE_RESPONSE", answer: { text: "Leaves fall and decay in autumn." } },
    { type: "POLL", answer: { choiceId: "n" } },
  ]);
  await attempt("Ben Franklin", "ben@grades.test", "2026-11-01T16:00:00Z", true, 0, [
    { type: "MULTIPLE_CHOICE", answer: { choiceId: "b" }, autoScore: 0 },
    { type: "FREE_RESPONSE", answer: { text: '=HYPERLINK("https://example.com")' } },
  ]);
  // The same email from a second browser: a new learner record and a newer attempt.
  await attempt("Ben Franklin", "Ben@grades.test", "2026-11-02T16:00:00Z", false, 1, [
    { type: "MULTIPLE_CHOICE", answer: { choiceId: "a" }, autoScore: 1 },
    { type: "FREE_RESPONSE", answer: { text: "Plants stop growing." } },
    { type: "POLL", answer: { choiceId: "s" } },
  ]);
}

/** A lesson with finished and unfinished learners, for the "Send to Canvas" tests. */
async function seedCanvas(ownerId: string) {
  await db.canvasConnection.deleteMany({ where: { userId: ownerId } });
  await db.canvasPush.deleteMany({ where: { userId: ownerId } });
  await db.learner.deleteMany({ where: { email: { endsWith: "@canvas.test" } } });
  const question = main.find((item) => item.type === "MULTIPLE_CHOICE")!;
  await createLesson(ownerId, "e2e-canvas", "E2E Canvas lesson", {}, [
    { durationSec: 10, items: [question] },
  ]);
  const lesson = await db.lesson.findUniqueOrThrow({
    where: { shareSlug: "e2e-canvas" },
    include: { interactions: true },
  });
  const learners: [string, string, boolean, number][] = [
    ["Casey Canvas", "casey@canvas.test", true, 1],
    ["Devon Canvas", "devon@canvas.test", true, 0],
    ["Una Unmatched", "una@canvas.test", true, 1],
    ["Will Waiting", "will@canvas.test", false, 1],
  ];
  for (const [name, email, completed, score] of learners) {
    const learner = await db.learner.create({ data: { name, email } });
    await db.attempt.create({
      data: {
        lessonId: lesson.id,
        learnerId: learner.id,
        status: completed ? "COMPLETED" : "IN_PROGRESS",
        startedAt: new Date("2026-11-03T15:00:00Z"),
        completedAt: completed ? new Date("2026-11-03T15:05:00Z") : null,
        timeSpentSec: 300,
        score,
        maxScore: 1,
        responses: {
          create: [
            {
              interactionId: lesson.interactions[0].id,
              answer: { choiceId: score ? "a" : "b" },
              autoScore: score,
            },
          ],
        },
      },
    });
  }
}

/** Lessons with captions in two languages, for the caption and transcript tests. */
async function seedCaptions(ownerId: string) {
  const english = [
    "Welcome to watershed science.",
    "A watershed is the land that drains to one stream.",
    "Between storms, groundwater feeds the stream.",
    "A café by the river depends on clean water.",
    "So a paved watershed floods faster after a storm.",
  ];
  const spanish = ["Bienvenidos a la ciencia de cuencas.", "Una cuenca drena hacia un solo arroyo."];
  const cues = (lines: string[]) => lines.map((text, i) => ({ startSec: i * 20, endSec: i * 20 + 15, text }));
  for (const [slug, title, settings] of [
    ["e2e-captions", "E2E captions lesson", { allowSkipAhead: true }],
    ["e2e-captions-off", "E2E captions off", { showCaptions: false, showTranscript: false }],
  ] as const) {
    await createLesson(ownerId, slug, title, settings, [{ durationSec: 120, items: [] }]);
    const lesson = await db.lesson.findUniqueOrThrow({
      where: { shareSlug: slug },
      include: { clips: true },
    });
    const clipId = lesson.clips[0].id;
    await db.captionTrack.create({ data: { clipId, language: "en", label: "English", cues: cues(english) } });
    await db.captionTrack.create({ data: { clipId, language: "es", label: "Español", cues: cues(spanish) } });
  }
}

/** A lesson with captions and one question, for the AI drafts tests. */
async function seedAi(ownerId: string) {
  await db.aiDraftRun.deleteMany({ where: { userId: ownerId } });
  const question = main.find((item) => item.type === "MULTIPLE_CHOICE")!;
  await createLesson(ownerId, "e2e-ai", "E2E AI lesson", {}, [{ durationSec: 120, items: [question] }]);
  const lesson = await db.lesson.findUniqueOrThrow({
    where: { shareSlug: "e2e-ai" },
    include: { clips: true },
  });
  const lines = [
    "Welcome to watershed science.",
    "A watershed is the land that drains to one stream.",
    "Between storms, groundwater feeds the stream.",
    "Pavement stops rain from soaking into the ground.",
    "So a paved watershed floods faster after a storm.",
  ];
  await db.captionTrack.create({
    data: {
      clipId: lesson.clips[0].id,
      language: "en",
      label: "English",
      cues: lines.map((text, i) => ({ startSec: 5 + i * 20, endSec: 20 + i * 20, text })),
    },
  });
}

/** Two lessons with class notes on: one worth points, one for the group tests. */
async function seedNotes(ownerId: string) {
  await db.learner.deleteMany({ where: { email: { endsWith: "@notes.example.com" } } });
  const question = main.find((item) => item.type === "MULTIPLE_CHOICE")!;
  await createLesson(
    ownerId,
    "e2e-notes",
    "E2E notes lesson",
    { notesEnabled: true, notesPoints: 5, notesTargetNotes: 1, notesTargetReplies: 1, allowSkipAhead: true },
    [{ durationSec: 120, items: [{ ...question, timeSec: 100 }] }],
  );
  // For the accessibility checks, so their posts stay out of the tests above.
  await createLesson(
    ownerId,
    "e2e-notes-a11y",
    "E2E notes screens",
    { notesEnabled: true, notesPoints: 2, allowSkipAhead: true },
    [{ durationSec: 120, items: [] }],
  );
  await createLesson(ownerId, "e2e-notes-groups", "E2E notes groups", { notesEnabled: true }, [
    { durationSec: 120, items: [] },
  ]);
}

/** The stand-in LMS of the LTI tests, registered as a platform, and a lesson with a free response. */
async function seedLti(ownerId: string) {
  const issuer = "http://localhost:4020";
  await db.learner.deleteMany({ where: { ltiPlatform: { issuer } } });
  await db.ltiPlatform.deleteMany({ where: { issuer } });
  await db.ltiPlatform.deleteMany({ where: { clientId: { startsWith: "e2e-ui-" } } });
  await db.ltiState.deleteMany({});
  await db.user.update({ where: { id: ownerId }, data: { lmsEmail: null } });
  await db.ltiPlatform.create({
    data: {
      name: "E2E LMS",
      issuer,
      clientId: "e2e-lti-client",
      authEndpoint: `${issuer}/auth`,
      tokenEndpoint: `${issuer}/token`,
      jwksUri: `${issuer}/jwks`,
    },
  });
  await createLesson(ownerId, "e2e-lti", "E2E LTI lesson", {}, [
    {
      durationSec: 4,
      items: [
        {
          timeSec: 1,
          type: "MULTIPLE_CHOICE",
          prompt: "<p>Which process removes carbon dioxide?</p>",
          config: {
            choices: [
              { id: "a", html: "Photosynthesis", correct: true },
              { id: "b", html: "Volcanoes", correct: false },
            ],
          },
        },
        { timeSec: 2, type: "FREE_RESPONSE", prompt: "<p>Explain the autumn rise.</p>", config: {} },
      ],
    },
  ]);
}

async function run() {
  // Counts from an earlier run must not limit this one.
  await db.rateLimit.deleteMany({});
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
  await seedGrades(owner.id);
  await seedCanvas(owner.id);
  await seedTrail(owner.id);
  await seedLti(owner.id);
  await seedAi(owner.id);
  await seedCaptions(owner.id);
  await seedNotes(owner.id);
  console.log("Seeded e2e lessons: /l/e2e, /l/e2e-clips, /l/e2e-draft, /l/e2e-grades, /t/e2e-trail");
}

run()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
