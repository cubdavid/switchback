# Switchback plan

## Stages

| # | Stage | Status |
| --- | --- | --- |
| 0 | Plan and scaffold | Done |
| 1 | Learner player: YouTube and Vimeo wrapper, pause at timestamps, side panel, eight interaction types, attempts, feedback, jumps, skip and speed settings, save and resume | Next |
| 2 | Authoring editor: timeline with drag-to-place markers, interaction editors, rich text and LaTeX, trim, skip segments, clip stitching, preview, folders, copy and share. Also caption upload (.vtt, .srt) and transcript storage (moved up from Stage 9) | |
| 3 | Gradebook and analytics: grid, grading queue, comments, per-question stats, CSV exports including Canvas-import format | |
| 4 | Trails: text pages, video lessons, quizzes, discussions, reflections, chapter navigation, optional locking, one combined score | |
| 5 | Canvas without admin help: share links, iframe embed code, embed testing in a Canvas page, Canvas CSV grade import, "Send to Canvas" with a personal access token | |
| 6 | SCORM 1.2 export of a quiz lesson or Trail | |
| 7 | Canvas LTI 1.3: launch, Deep Linking, AGS grade passback, re-sync after manual grading, admin setup guide, tested on a local LTI test platform first | |
| 8 | AI question drafts from transcripts with the Claude API | |
| 9 | Searchable transcript panel, caption display and a full accessibility audit | |
| 10 | Social video annotation: timestamped threads, replies, upvotes, mentions, groups, participation scoring, moderation, AI confusion report | |
| 11 | Hardening and deploy: security review, rate limits, backups, privacy page, production deploy with owner approval | |
| 12 | Optional extras from the Later list, one at a time, only when asked | |

Later list: Live mode, learner-created lessons with peer feedback, playlists with certificates,
video file uploads, Kaltura or Panopto sources.

## Stage 1 tasks (next)

1. Pure logic with tests in `src/lib/`: grading for each type (partial credit for Check All and
   Fill in the Blank), attempt rules (1 to 10 or unlimited), jump resolution (per choice, on
   correct, on incorrect), playback timeline (trim, skip segments, clip order), skip-ahead guard.
2. Player wrapper with one interface over the YouTube IFrame Player API and the Vimeo Player SDK.
3. Learner identity for share links: name and email form, signed cookie (partitioned for iframes)
   plus a signed token fallback.
4. Server actions: start or resume attempt, submit answer (graded on the server), save position,
   complete attempt, retake.
5. Side panel UI for all eight types. Below the player on phones. Focus moves to the panel and a
   live region announces the pause.
6. Polls and discussions refresh by short polling.
7. E2E tests with a fake player (YouTube is unreachable in CI) plus manual checks on real video.

## Decisions

| Date | Decision | Why |
| --- | --- | --- |
| 2026-12-10 | LTI 1.3 as a small in-house implementation on `jose`, no ltijs | ltijs needs MongoDB and an Express server. Neither fits Next.js on Vercel |
| 2026-12-10 | SCORM 1.2, thin online wrapper | Most widely supported version. YouTube and Vimeo need internet anyway. Answers stay in our database so the gradebook keeps working |
| 2026-12-10 | Captions upload and transcript storage move to Stage 2 | AI drafts in Stage 8 need transcripts |
| 2026-12-10 | Accessibility is built into every stage. Stage 9 is the audit | Retrofitting costs more |
| 2026-12-10 | Instructor sign-in limited to `INSTRUCTOR_EMAILS` | Only the owner signs in at launch. Each lesson still has an owner, so opening sign-up later needs no migration |
| 2026-12-10 | Hosting: Vercel Hobby plus Supabase Free (Postgres and Storage) | Owner has accounts. Must stay free |
| 2026-12-10 | Prisma 6, not 8 | npm `latest` is a release candidate of 8. Version 6 is stable and supported by the Auth.js adapter |
| 2026-12-10 | Cache Components stays on (the Next.js 16 scaffold default) | Becomes the only mode in the next major version |
| 2026-12-10 | Fonts from the `geist` npm package | No build-time download from Google Fonts |
| 2026-12-10 | Live updates by short polling | Vercel has no long-lived WebSockets. Free and simple |
| 2026-12-10 | Embedded sessions use partitioned cookies plus a signed token fallback | Browsers block third-party cookies inside the Canvas iframe |
| 2026-12-10 | E2E setup uses `prisma migrate deploy`, never `migrate reset` | Non-destructive. Prisma blocks reset for AI agents |
| 2026-12-10 | Alpenglow Education brand colors in `src/app/globals.css`: blue `#00578b` (primary), yellow `#fab24d` (accent fills and decoration only) | Supplied by the owner. Yellow fails contrast as text on white |

| 2026-12-10 | Lessons and interactions are archived (`archivedAt`), not deleted, once learners have worked on them | A delete would cascade and erase graded answers |
| 2026-12-10 | `Attempt` and `TrailAttempt` carry an optional `resourceLinkId` | The same learner may meet the same lesson in two Canvas assignments or courses. Grade passback needs to know which |
| 2026-12-10 | Google sign-in links to an existing account by email, only when Google reports the email verified | The allowlist gates every sign-in |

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
- Trails: `Trail`, `TrailLeg`, `TrailAttempt`. Stage 4 will extend how quiz and discussion legs
  hold their interactions.
- LTI: `LtiPlatform`, `LtiDeployment`, `LtiResourceLink`, `LtiState`, `GradeSync`.
- Stage 10 adds `Annotation`, `AnnotationVote`, `Group`, `GroupMember`.
