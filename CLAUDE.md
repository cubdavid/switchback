# Switchback

Interactive video lessons for college instructors, delivered into Canvas. Instructors place
interactions at timestamps in YouTube or Vimeo videos. Learners answer in a side panel while the
video is paused. Scores go to a gradebook and to Canvas.

Read `PROGRESS.md` first (current state, how to run, what is next), then `PLAN.md` (stages and
decisions). Next.js in this repo is newer than most training data: see @AGENTS.md and read the
bundled docs in `node_modules/next/dist/docs/` before using a Next.js API.

## Commands

| Task                                                         | Command                        |
| ------------------------------------------------------------ | ------------------------------ |
| Start local Postgres (Docker)                                | `npm run db:up`                |
| Cloud container setup (system Postgres, .env, migrate, seed) | `bash scripts/cloud-setup.sh`  |
| Apply migrations, create a new one                           | `npm run db:migrate`           |
| Seed the demo lesson                                         | `npm run db:seed`              |
| Dev server                                                   | `npm run dev`                  |
| Lint                                                         | `npm run lint`                 |
| Typecheck                                                    | `npm run typecheck`            |
| Unit tests (Vitest)                                          | `npm test`                     |
| Production build                                             | `npm run build`                |
| Vercel build (migrate deploy, optional demo seed, build)     | `npm run vercel-build`         |
| End-to-end tests (Playwright, needs a build first)           | `npm run build && npm run e2e` |

A stage is done only when lint, typecheck, unit tests, build and e2e all pass.

## Structure

- `prisma/schema.prisma`: data model. `prisma/seed.ts`: demo lesson.
- `src/auth.ts`: Auth.js (magic link, optional Google, instructor allowlist).
- `src/lib/`: framework-free logic with tests beside each file (`*.test.ts`).
  - `interactions/schema.ts`: Zod schemas for the eight interaction types, jumps, feedback.
  - `lesson/settings.ts`: lesson settings schema. `crypto.ts`: AES-256-GCM for stored secrets.
  - `player/`: grading, attempt rules, jumps, playback engine, learner-safe views (all unit tested).
- `src/server/play.ts`: server side of the player (attempts, grading, progress, polls, discussions).
- `src/lib/editor/`: editor validation, defaults, fill-blank bracket syntax, jump remapping (tested).
- `src/server/editor.ts`: server side of the dashboard and editor (ownership checks live here).
  `src/app/dashboard/actions.ts`: the server actions that call it.
- `src/components/editor/`: lesson editor UI (timeline, interaction form, Tiptap rich text).
- `src/lib/gradebook/`: gradebook totals, learner grouping, question stats, CSV (tested).
  `src/server/gradebook.ts`: gradebook queries and grading. `src/components/gradebook/`: the UI.
- `src/lib/trail/`: Trail settings, progress, locking, the combined score, grades grid and CSV
  (tested). `src/server/trails.ts`: Trail editor and grades. `src/server/trail-play.ts`: the
  learner side. `src/components/trail/`: Trail editor, learner pieces and the quiz player.
  A Trail section is a `TrailLeg`. Quiz, discussion and reflection sections keep their questions
  in a `Lesson` of kind `QUESTIONS` (no video) and reuse the player server and the gradebook.
- `src/lib/canvas/canvas.ts`: Canvas address check, embed code, record of a send, grade matching
  (tested). `src/server/canvas.ts`: the Canvas connection (encrypted token), Send to Canvas and
  Send grades. `src/app/dashboard/canvas-actions.ts`: its server actions.
  `src/components/canvas/`: the UI. `e2e/support/fake-canvas.mjs`: stand-in Canvas for tests.
- `src/lib/scorm/`: SCORM 1.2 package (manifest, launcher page, zip writer) and the messages the
  launcher and the learner page exchange (tested). `src/server/scorm.ts`: score of record.
  `src/server/scorm-export.ts` and `/dashboard/{lessons,trails}/[id]/scorm`: the download.
  `src/app/scorm-actions.ts` and `src/components/player/scorm-bridge.tsx`: the learner side.
- `src/lib/lti/`: LTI 1.3 claims, Deep Linking and score messages, the Canvas settings file and
  the plain pages shown inside the LMS frame (tested). `src/server/lti.ts`: tool key, platforms,
  launch checks, Deep Linking, score sync (AGS). `src/app/api/lti/`: login, launch, deeplink,
  jwks, config.json. `/dashboard/lti` and `src/components/lti/`: the UI. `LTI-SETUP.md`: guide for
  the Canvas admin. `e2e/support/fake-lti.mjs`: stand-in LMS for tests.
- `src/lib/ai/drafts.ts`: AI question drafts: transcript, prompt, answer parser, stored drafts
  (tested). `src/server/ai-drafts.ts`: prompt, paste import, the Claude API call, review.
  `src/app/dashboard/ai-actions.ts`: its server actions.
  `src/components/editor/ai-drafts-panel.tsx`: the UI. `e2e/support/fake-anthropic.mjs`: stand-in
  Anthropic API for tests.
- `src/lib/notes/notes.ts`: class notes logic: display names, participation points, confusion
  spots, name removal and the report prompt (tested). `src/server/notes.ts`: learner posts, votes
  and groups, instructor moderation and the AI report. `src/server/notes-score.ts`: participation
  points for every score total. `src/app/l/[slug]/note-actions.ts` and
  `src/app/dashboard/note-actions.ts`: the server actions.
  `src/components/player/notes-panel.tsx` and `src/components/editor/notes-admin.tsx`: the UI.
- `src/lib/rate-limit.ts`: rate limit rules (tested). `src/server/rate-limit.ts`: the counter
  (table `RateLimit`, hashed keys, fails open). `src/server/backup.ts` and `/dashboard/backup`:
  the instructor's backup file. `src/server/learners.ts`, `src/app/dashboard/data-actions.ts`,
  `src/components/data/` and `/dashboard/data`: learner record search and deletion.
  `/privacy`: the public privacy notice. `LAUNCH.md`: the owner's launch checklist.
  `.github/workflows/keep-alive.yml`: daily call to `/api/health`.
- `src/lib/lesson/transfer.ts`: the lesson file (export and import, content only, tested).
  `src/server/lesson-transfer.ts` and `/dashboard/lessons/[id]/export`, `/dashboard/lessons/import`.
  `src/lib/lesson/h5p.ts`: H5P Interactive Video to lesson file (tested). `src/lib/zip-read.ts`:
  reads named files out of a zip, in the browser (tested). `e2e/support/h5p.ts`: test packages.
- `src/lib/dashboard/folders.ts`: open and closed folder state (tested).
  `src/components/dashboard/dashboard-view.tsx`: accordion folders, drag and drop, More menus.
- `src/lib/editor/autosave.ts` (tested) and `src/components/editor/use-auto-save.ts`: editor
  auto-save and its status line.
- `src/components/site-header.tsx`: `InstructorHeader` (every `/dashboard/*` page) and
  `SiteHeader` (public and learner pages). Both carry the Dashboard button for an instructor.
  `src/app/globals.css`: design tokens, light and dark. `src/components/ui/menu.tsx`: menus.
- `src/lib/player/transcript.ts`: caption line and transcript logic (tested).
  `src/components/player/transcript-panel.tsx`: the UI, under the video.
- `e2e/a11y.spec.ts`: axe on every screen plus a 320 pixel reflow check. Add each new screen to it.
- `src/components/player/`: the player UI and the YouTube and Vimeo wrappers.
- `src/app/`: routes. `/` home, `/signin`, `/dashboard` (instructor), `/dashboard/lessons/[id]`
  (editor), `/dashboard/lessons/[id]/grades` (gradebook and CSV export), `/dashboard/canvas` (Canvas connection), `/dashboard/lti` (LTI connection), `/dashboard/trails/[id]` (Trail editor), `/dashboard/trails/[id]/grades` (Trail grades and CSV
  export), `/copy/[token]` (colleague copy), `/l/[slug]` (learner lesson), `/t/[slug]` (learner
  Trail).
- `src/components/ui/`: shadcn/ui components (base-nova style, Base UI primitives).
- `e2e/`: Playwright tests. They run against the `switchback_test` database with a stand-in video
  player (`E2E_TEST_HOOKS=1`) and the lessons from `prisma/seed-e2e.ts`.

## Rules

Product

- Switchback is an original product. Do not copy PlayPosit's name, logo, wording or visual design.
- YouTube policy: never overlay content on the YouTube player and never hide its controls.
  Interactions show in the side panel (below the player on phones) while the video is paused.
- Blocking skip-ahead is best-effort (detect a forward seek past the furthest point watched and
  seek back). Label it "best-effort" in the settings UI.
- Design: colors come from the tokens in `globals.css`, never a raw hex in a component. Blue
  (`primary`) is for actions, yellow (`accent`) marks the current place. Every new screen must
  read in light and dark. Every instructor page uses `InstructorHeader`. Every drag action needs
  a menu or button path.
- WCAG 2.1 AA on every screen, built in as each screen is written: keyboard access, visible focus,
  labels, live-region announcements, 4.5:1 text contrast.

Data and safety

- FERPA: store only name, email, LMS user ID, answers and scores for learners. Every learner row
  must cascade on Learner delete.
- Never log answers, tokens, magic links (outside local dev) or secrets. Prisma query logging stays off.
- Encrypt stored secrets with `src/lib/crypto.ts`.
- The Canvas token goes only to the origin approved by `canvasBaseUrl` and never to the browser.
- Only `/l/*`, `/t/*` and `/api/lti/*` load inside a frame on another site (`next.config.ts`).
  Keep every instructor page out of that exemption.
- An LTI launch counts only after signature, issuer, audience, one-time state and nonce all pass
  (`src/server/lti.ts`). Never log ID tokens, access tokens or the tool's private key. Staff
  launches are previews and never send a score.
- Every migration that creates a table must also run `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`
  on the new table (Supabase exposes the public schema through its Data API).
- Never send interaction configs (correct answers) to the browser. Grade on the server.
- AI drafts: send only the lesson title and captions to Claude, never learner data. A draft
  reaches the timeline only when the instructor adds it. The API key goes only to
  `api.anthropic.com` and never to the browser.
- Class notes: classmates see a first name and last initial only. Never send another learner's
  full name, email or ID to a learner's browser. The AI confusion report is the one case where
  learner writing goes to Claude: note text only, after `scrub` removes names, emails and
  mentions. Never store the report. Every place that totals a lesson score adds the participation
  points from `src/server/notes-score.ts`.
- Rate limits: every public write that needs no sign-in (join forms, SCORM entry, sign-in, LTI
  login) and every bulk export goes through `hit` in `src/server/rate-limit.ts`. Keys are hashed.
  Never store a raw address or email in `RateLimit`.
- The backup file never holds secrets (tokens, keys, sessions, copy links) and only the signed-in
  instructor's own data. Learner deletion removes only work on the instructor's own lessons and
  Trails, and the `Learner` row only when no other instructor holds work from that learner.
- A lesson file never holds learner data, row IDs or secrets. An import passes the same checks as
  the editor (`validateClip`, `validateInteraction`, `parseLessonSettings`) and always makes a
  draft owned by the signed-in instructor. An H5P import is translated to a lesson file first and
  then takes the same path. A fill-in sentence from H5P must never keep a starred answer.
- Keep `/privacy` true. Change the page in the same commit as any change to what is stored about
  learners or who sees it.
- Addresses an instructor types for an LMS must pass `isPublicHost` (`src/lib/lti/lti.ts`) before
  the server fetches them. An LMS that is turned off (`LtiPlatform.active`) gets no launch, no
  Deep Linking and no scores.
- Only the production build runs migrations (`scripts/vercel-build.sh`).
- Never run destructive commands (`migrate reset`, `db push --force-reset`, `DROP`, `TRUNCATE`)
  against anything other than a local or test database. Prisma also blocks these for AI agents
  without the owner's explicit consent. Respect the block.
- Never deploy to production or change production settings without asking the owner first.

Engineering

- Stack: Next.js App Router, TypeScript, Tailwind 4, shadcn/ui, Prisma 6, PostgreSQL, Auth.js v5,
  Zod 4, Vitest, Playwright. Prefer simple, well-known libraries. Ask before adding a major one.
- Cache Components is on. Code reading cookies, params or the database must sit inside
  `<Suspense>` (see `src/app/dashboard/page.tsx` for the pattern).
- Validate every JSON column with its Zod schema on write and on read.
- Write tests for grading logic, jump logic and attempt rules.
- Run Playwright with `--trace off`.
- Work one stage at a time. End each stage with green checks, a commit, a push, an updated
  `PROGRESS.md`, a fresh-eyes review by a subagent and a click-through checklist for the owner.
- Free tier only: Vercel Hobby and Supabase Free. Do not add paid services.
