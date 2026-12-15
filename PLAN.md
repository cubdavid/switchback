# Switchback plan

## Stages

| #   | Stage                                                                                                                                                                                                                                                   | Status |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 0   | Plan and scaffold                                                                                                                                                                                                                                       | Done   |
| 1   | Learner player: YouTube and Vimeo wrapper, pause at timestamps, side panel, eight interaction types, attempts, feedback, jumps, skip and speed settings, save and resume                                                                                | Done   |
| 2   | Authoring editor: timeline with drag-to-place markers, interaction editors, rich text and LaTeX, trim, skip segments, clip stitching, preview, folders, copy and share. Also caption upload (.vtt, .srt) and transcript storage (moved up from Stage 9) | Done   |
| 3   | Gradebook and analytics: grid, grading queue, comments, per-question stats, CSV exports including Canvas-import format                                                                                                                                  | Done   |
| 4   | Trails: text pages, video lessons, quizzes, discussions, reflections, chapter navigation, optional locking, one combined score                                                                                                                          | Done   |
| 5   | Canvas without admin help: share links, iframe embed code, embed testing in a Canvas page, Canvas CSV grade import, "Send to Canvas" with a personal access token                                                                                       | Done   |
| 6   | SCORM 1.2 export of a quiz lesson or Trail                                                                                                                                                                                                              | Done   |
| 7   | Canvas LTI 1.3: launch, Deep Linking, AGS grade passback, re-sync after manual grading, admin setup guide, tested on a local LTI test platform first                                                                                                    | Done   |
| 8   | AI question drafts from transcripts with the Claude API                                                                                                                                                                                                 | Done   |
| 9   | Searchable transcript panel, caption display and a full accessibility audit                                                                                                                                                                             | Done   |
| 10  | Social video annotation: timestamped threads, replies, upvotes, mentions, groups, participation scoring, moderation, AI confusion report                                                                                                                | Done   |
| 11  | Hardening and deploy: security review, rate limits, backups, privacy page, production deploy with owner approval                                                                                                                                        | Done   |
| 12  | Optional extras from the Later list, one at a time, only when asked                                                                                                                                                                                     |        |

Later list: Live mode, learner-created lessons with peer feedback, playlists with certificates,
video file uploads, Kaltura or Panopto sources.

## Decisions

| Date       | Decision                                                                                                                                 | Why                                                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-10 | LTI 1.3 as a small in-house implementation on `jose`, no ltijs                                                                           | ltijs needs MongoDB and an Express server. Neither fits Next.js on Vercel                                                          |
| 2026-12-10 | SCORM 1.2, thin online wrapper                                                                                                           | Most widely supported version. YouTube and Vimeo need internet anyway. Answers stay in our database so the gradebook keeps working |
| 2026-12-10 | Captions upload and transcript storage move to Stage 2                                                                                   | AI drafts in Stage 8 need transcripts                                                                                              |
| 2026-12-10 | Accessibility is built into every stage. Stage 9 is the audit                                                                            | Retrofitting costs more                                                                                                            |
| 2026-12-10 | Instructor sign-in limited to `INSTRUCTOR_EMAILS`                                                                                        | Only the owner signs in at launch. Each lesson still has an owner, so opening sign-up later needs no migration                     |
| 2026-12-10 | Hosting: Vercel Hobby plus Supabase Free (Postgres and Storage)                                                                          | Owner has accounts. Must stay free                                                                                                 |
| 2026-12-10 | Prisma 6, not 8                                                                                                                          | npm `latest` is a release candidate of 8. Version 6 is stable and supported by the Auth.js adapter                                 |
| 2026-12-10 | Cache Components stays on (the Next.js 16 scaffold default)                                                                              | Becomes the only mode in the next major version                                                                                    |
| 2026-12-10 | Fonts from the `geist` npm package                                                                                                       | No build-time download from Google Fonts                                                                                           |
| 2026-12-10 | Live updates by short polling                                                                                                            | Vercel has no long-lived WebSockets. Free and simple                                                                               |
| 2026-12-10 | Embedded sessions use partitioned cookies plus a signed token fallback                                                                   | Browsers block third-party cookies inside the Canvas iframe                                                                        |
| 2026-12-10 | E2E setup uses `prisma migrate deploy`, never `migrate reset`                                                                            | Non-destructive. Prisma blocks reset for AI agents                                                                                 |
| 2026-12-10 | Alpenglow Education brand colors in `src/app/globals.css`: blue `#00578b` (primary), yellow `#fab24d` (accent fills and decoration only) | Supplied by the owner. Yellow fails contrast as text on white                                                                      |

| 2026-12-10 | Lessons and interactions are archived (`archivedAt`), not deleted, once learners have worked on them | A delete would cascade and erase graded answers |
| 2026-12-10 | `Attempt` and `TrailAttempt` carry an optional `resourceLinkId` | The same learner may meet the same lesson in two Canvas assignments or courses. Grade passback needs to know which |
| 2026-12-10 | Google sign-in links to an existing account by email, only when Google reports the email verified | The allowlist gates every sign-in |

| 2026-12-10 | Interaction panel sits left of the video on desktop | Owner request |
| 2026-12-10 | Best score across tries is kept. A seek never fires an interaction. A new browser with a known email creates a new learner | See `PROGRESS.md`, "Rules worth knowing" |
| 2026-12-10 | Share-link learners are identified by a signed token (HS256, `AUTH_SECRET`), no extra column | Simple, and deletable with the learner row |
| 2026-12-10 | Added `jose`, `sanitize-html`, `katex`, `@vimeo/player`, `server-only` | Tokens, safe rich text, math, Vimeo |

| 2026-12-10 | Rich text editor is Tiptap 3 (starter kit, image, subscript, superscript) | Owner choice. Free, well known, accessible toolbar |
| 2026-12-10 | Images are added by https link with alt text. No uploads | Owner choice. Keeps storage free |
| 2026-12-10 | Captions are stored as parsed cues (JSON) on `CaptionTrack` in Postgres | No file storage needed. Stage 8 and Stage 9 read the cues |
| 2026-12-10 | Fill in the Blank is authored as a sentence with `[answer|alternate]` brackets | Faster to type than a form per blank |
| 2026-12-10 | Preview as learner uses a `Learner` row with `isPreview = true`, cleared on each preview | The preview runs the real player and grading. Counts and gradebooks exclude it |
| 2026-12-10 | Each interaction has its own Save button. Leaving unsaved work asks first | Clear for the author. No silent loss, no half-saved questions |
| 2026-12-10 | Instructor sign-in on the deployed site uses Google | Owner choice. Free and needs no email server |
| 2026-12-10 | Gradebook groups learners by email. The newest completed attempt is the grade of record | A new browser creates a new learner record. A retake resets the score (owner brief) |
| 2026-12-10 | Question analytics are tables, with no charts | Accessible by default and no chart library |
| 2026-12-10 | Send to Canvas asks graded or ungraded each time. Graded adds a no-submission assignment as the gradebook column | Owner choice. Some activities are ungraded |
| 2026-12-10 | Grades reach Canvas by a Send grades button (owner's token, matched by email). The CSV stays as a backup | Owner choice. No admin help needed |
| 2026-12-10 | Canvas calls go only to https hosts ending in instructure.com, plus hosts in `CANVAS_EXTRA_HOSTS` | The server holds a token. A strict address check blocks misuse |
| 2026-12-10 | New Canvas items are unpublished unless the instructor ticks Publish | Safe default. The instructor reviews in Canvas first |
| 2026-12-11 | SCORM learners start with the name from the LMS and no email. A new browser makes a new learner record | Owner choice. No form. The name is never used to look up an existing learner, so nobody signs in as someone else |
| 2026-12-11 | SCORM reports a score once the work is finished, and again each time the learner opens the activity | Owner choice. A manual grade given later reaches Canvas on the next visit |
| 2026-12-11 | The zip is written by a small store-only writer in `src/lib/scorm/package.ts` | Two small text files. No new library |
| 2026-12-11 | AI drafts work two ways: copy and paste through the owner's own Claude chat, or one click when `ANTHROPIC_API_KEY` is set | Owner choice. The free path keeps the product at zero cost. The key is optional |
| 2026-12-11 | The one-click path uses `claude-opus-5-5` | Owner choice |
| 2026-12-11 | AI drafts wait in a review list. Only drafts the instructor adds reach the timeline | Owner choice. Learners never see an unreviewed AI question |
| 2026-12-11 | Captions show in a line under the video, never over the player | YouTube policy. The player's own caption button still works |
| 2026-12-11 | The transcript stays readable ahead of the video when skipping is off. Only moving the video is limited | Learners who rely on text need the whole transcript |
| 2026-12-11 | `@axe-core/playwright` added (dev only) | The standard automated accessibility checker. Runs on every screen in e2e |
| 2026-12-11 | `@anthropic-ai/sdk` added | Official SDK. Typed errors, retries and timeouts with no hand-written HTTP |

## Known platform limits to design around

- Canvas pages support only "view" and "mark done" module requirements. "Score at least X" needs
  an assignment, which means SCORM (Stage 6) or LTI (Stage 7).
- The Canvas REST API has no endpoint for uploading a SCORM package. Show click-by-click steps.
- Supabase Free pauses a project after about a week without activity. Plan a keep-alive in Stage 11.
- Vercel Hobby is for non-commercial use. Revisit if Switchback is sold.

## Data model

See `prisma/schema.prisma`. Summary:

- Instructors: `User` plus Auth.js tables. `CanvasConnection` holds an encrypted Canvas token.
- Content: `Folder`, `Lesson` (settings JSON, share slug, copy token), `Clip` (provider, video ID,
  trim, skip segments), `Interaction` (type, prompt, config JSON, points, attempts, feedback,
  jump), `CaptionTrack`.
- Learner work: `Learner`, `Attempt` (number, times, furthest point, score), `Response` (tries,
  answer, auto and manual score, comment), `DiscussionPost`.
- Trails: `Trail`, `TrailLeg` (a "section" in the app), `TrailAttempt`. Quiz, discussion and
  reflection sections point at a `Lesson` of kind `QUESTIONS` that holds their interactions.
- LTI: `LtiPlatform`, `LtiDeployment`, `LtiResourceLink`, `LtiState`, `LtiKey`, `GradeSync`.
- AI drafts: `Lesson.aiDrafts` (review list, JSON) and `AiDraftRun` (one row per API call).
- Stage 10 adds `Annotation`, `AnnotationVote`, `Group`, `GroupMember`.
- Stage 11 adds `RateLimit` (hashed key, window, count) and `LtiPlatform.active`.

| 2026-12-10 | Quiz, discussion and reflection sections of a Trail keep their questions in a `Lesson` of kind `QUESTIONS` with no video | One set of tables and one grading path for every answer. The gradebook works unchanged |
| 2026-12-10 | Trail score is a sum of points across sections that count. One Trail switch opens sections in order. Quiz questions show one at a time. Trail grades ship as a grid plus two CSV files | Owner choices at the start of Stage 4 |
| 2026-12-10 | Trail scores are computed live from section attempts, not stored | Manual grading and retakes change section scores. A stored copy would go stale |
| 2026-12-11 | LTI 1.3 is built in-house on `jose`. The tool key is made on first use and stored encrypted | One small, tested module. No extra library to keep patched |
| 2026-12-11 | LTI students are matched by platform plus LTI user ID. Teachers launch as preview learners | The LMS verifies who the person is. A teacher's own answers never reach a gradebook |
| 2026-12-11 | The Deep Linking picker finds the instructor by the email the LMS sends (sign-in email or `User.lmsEmail`) | The instructor's session cookie does not travel into the LMS frame |
| 2026-12-11 | LTI attempts are shared across course links (`Attempt.resourceLinkId` stays null). `GradeSync` rows record which links a student opened | One body of work per student per lesson. Each linked gradebook gets the same score |
| 2026-12-11 | Class notes: whole class by default, optional instructor-made groups that learners pick once | Owner choice. Small classes need no setup |
| 2026-12-11 | Participation points are all or nothing on a count of notes and replies, and live inside the lesson total | Owner choice. One number reaches Canvas, with no second assignment |
| 2026-12-11 | Classmates see first name and last initial. The instructor sees full names | Owner choice. Least identity shared between students |
| 2026-12-11 | The AI confusion report sends note text with names, emails and mentions removed. It is never stored | Owner choice. The one exception to "no learner data to Claude" |
| 2026-12-12 | Previews get a second Supabase project. Only the production build runs migrations until `PREVIEW_HAS_OWN_DATABASE=1` | Owner choice. A preview never changes production data again |
| 2026-12-12 | Production sign-in is Google only. The email form shows only when `EMAIL_SERVER` is set | Owner choice. No mail service to pay for or keep running |
| 2026-12-12 | Backups are a JSON file the instructor downloads from the dashboard | Owner choice. Student data stays out of GitHub and third services |
| 2026-12-12 | "Not you?" is hidden for learners who arrive from an LMS. The transcript stays readable ahead | Owner choice |
| 2026-12-12 | Rate limits live in a Postgres table with hashed keys and fail open | Free tier. No extra service. A limit never takes the site down |
| 2026-12-12 | LMS learners get a 24 hour sign-in. Share-link learners keep 180 days | The LMS signs a student in again on every click, so a long token is only risk |
| 2026-12-12 | Lesson editor saves by itself with a status line. No Save button | Owner choice. A question added for the first time still needs "Add to lesson" |
| 2026-12-12 | Lesson files hold content only: no learners, no scores, no IDs | Owner choice. A file is safe to hand to a colleague |
| 2026-12-12 | Redesign keeps the Alpenglow blue and yellow. Dark appearance follows the device | Owner choice. Blue is for actions, yellow marks the current place |
| 2026-12-12 | Folder open and closed state is kept in the browser, not the database | No migration. The state is a view preference, not course data |
| 2026-12-15 | H5P import covers the Interactive Video type only, and the browser unpacks the file | Owner request. It is the one H5P type that matches a Switchback lesson. Packages are larger than a request may be |
