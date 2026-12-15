# Progress

Last updated: 2026-12-12, redesign and dashboard changes.

## Done

Stage 0, plan and scaffold:

- Next.js 16 (App Router, Cache Components), TypeScript, Tailwind 4, shadcn/ui.
- Prisma 6 schema and first migration for instructors, content, learner work, Trails, Canvas and LTI.
- Auth.js v5: magic link (prints to the server console in dev), optional Google, instructor allowlist.
- Zod schemas for the eight interaction types, jump rules, feedback and lesson settings.
- AES-256-GCM helper for stored secrets.
- Pages: home, sign in, dashboard (folders and lessons, read-only), lesson preview at `/l/[slug]`.
- Seeded demo lesson at `/l/demo` with all eight interaction types.
- 21 unit tests (Vitest), 5 end-to-end tests (Playwright), GitHub Actions CI.
- Fresh-eyes review done. Fixes applied in the second Stage 0 commit (auth hardening, schema
  changes for LTI attempts and soft delete, stricter validation, accessibility).

Deploy prep (after Stage 0): `DEPLOY.md` guide, `vercel-build` script, Row Level Security on all
tables. The owner approved a preview deploy on 2026-12-10. Vercel and Supabase account steps are
the owner's to do. Sign-in on the deployed site needs SMTP or Google credentials.

Stage 1, learner player:

- Lesson page at `/l/[slug]` is the working player. Panel on the left, video on the right (owner
  request). On phones the panel sits below the video.
- One wrapper over the YouTube IFrame Player API and the Vimeo Player SDK
  (`src/components/player/video.ts`), plus a stand-in player used only by automated tests.
- Pure, tested logic in `src/lib/player/`: grading (partial credit), attempt rules, jump rules and
  the playback engine (pause at timestamps, trim, skip segments, best-effort skip blocking).
- All eight interaction types in `src/components/player/interaction-card.tsx`. Answers are graded
  on the server (`src/server/play.ts`). The browser never receives correct answers, accepted
  blanks, choice feedback, jump targets or rubrics.
- Share-link learners enter a name and email. A signed token (cookie plus sessionStorage fallback
  for iframes) identifies them. Progress saves every 10 seconds and resumes after a reload.
- Retakes create a new attempt with a score of zero. Earlier attempts stay.
- Polls and discussions refresh every 5 seconds.
- LaTeX renders on the server with KaTeX (MathML included for screen readers). Rich text is
  sanitized on output.
- Accessibility: focus moves to the question when the video pauses, a live region announces
  pauses, jumps and blocked skips, and every control has a label.
- 88 unit tests and 12 end-to-end tests.

Rules worth knowing (all covered by tests):

- The best score across tries is kept.
- Attempt limits apply to Multiple Choice, Check All and Fill in the Blank. Other types take one
  submission.
- Interactions fire when playback crosses their timestamp. A seek does not fire them.
- An interaction placed outside the trimmed range fires at the nearest edge. One placed inside a
  skip segment fires where the segment starts. One placed on the very end fires before the clip ends.
- Dragging to the end of the video counts as a skip when skip-ahead is off.
- A zero-point question shows Correct or Not quite when answered and shows Done afterward.
- A jump on the chosen answer beats the "on correct" or "on incorrect" jump. Partial credit counts
  as incorrect for jumps.
- A lesson completes when the last clip ends. Unanswered questions score zero.
- The same email typed in a new browser creates a new learner record. This blocks one student from
  opening another student's answers by typing their email. The gradebook (Stage 3) groups by email.

Stage 2, authoring editor:

- Dashboard (`/dashboard`): create a lesson from a YouTube or Vimeo address, folders (create,
  rename, delete, move a lesson), copy a lesson, remove a lesson, preview as a learner.
- Editor (`/dashboard/lessons/[id]`) with three sections: Build, Settings, Share.
  - Build: the video with its own controls, a timeline with one marker per interaction (drag a
    marker or use the arrow keys, Shift moves 10 seconds), forms for all eight interaction types,
    trim, skipped parts, several video parts (add, reorder, remove) and caption upload.
  - Settings: title, description, folder, due date and the playback rules. The skip-ahead and
    speed blocks are labelled best-effort.
  - Share: publish or return to draft, share link, iframe embed code, colleague copy link.
- Rich text with Tiptap: bold, italic, underline, lists, links, subscript, superscript, images by
  https link with alt text. Math is typed as `$...$` and rendered with KaTeX. "Show learner view"
  renders the sanitized result.
- Fill in the Blank is typed as one sentence with answers in brackets:
  `Plants take in [carbon dioxide|CO2].`
- Everything an instructor saves passes `src/lib/editor/validate.ts` (Zod, sanitized rich text,
  jump targets, times inside the trimmed video). Ownership is checked in `src/server/editor.ts`.
- Jumps name a video part by position. Reordering or removing a part rewrites them.
- An interaction or lesson with learner answers is archived, never deleted. A video part with
  answered interactions cannot be removed.
- Preview as learner signs the instructor in as a preview learner (`Learner.isPreview`). Each
  preview starts fresh. Preview learners stay out of learner counts.
- Captions (.vtt or .srt, up to 2 MB) are parsed and stored as cues in Postgres. The learner
  transcript panel comes in Stage 9. AI drafts in Stage 8 read the same cues.
- Colleague copy link (`/copy/[token]`): a signed-in instructor adds their own draft copy. No
  learner data travels with a copy.
- 122 unit tests and 16 end-to-end tests.
- Fresh-eyes review done. No critical or high findings. Fixed: feedback fields lost spaces and
  symbols, preview votes and posts showed to real learners, stale jump targets after moving a
  part, learners mid-lesson lost their place when parts moved, the folder picker moved a lesson on
  every arrow key, missing size caps on interaction content, discussion posts lost on removal.

Deferred from the Stage 2 review (low severity):

- Unsaved-change warning covers the interaction form only, not Settings or Trim and skip.
- `duplicateLesson` and the jump remap write JSON copied from validated rows without a second
  Zod pass.
- The editor re-renders four times a second while polling video time. Move the time state into
  the timeline when the editor feels slow.
- Timeline markers lack Home and End keys. Each arrow press saves to the server.
- `TimeField` keeps the last valid time when the typed text is not a time, with no announcement.
- A double click on Preview may create two preview learners. Preview replaces a learner cookie
  in the same browser.

Stage 3, gradebook and analytics:

- Gradebook at `/dashboard/lessons/[id]/grades`, linked from each dashboard row and the editor.
- Learners: one row per person with status, score, percent, attempts, time and answers waiting
  for a grade. Open a learner to read every answer in every attempt.
- Needs grading: ungraded Free Response answers grouped by question. Grade one with a score and
  a comment, or give one score to every ungraded answer.
- Any scored answer takes a manual score and a comment. A manual score beats the automatic one.
  Clearing the score box returns to the automatic score.
- Questions: answered count, average and full-credit count per question, plus a table of how
  many learners picked each choice.
- Two CSV downloads: every attempt with answers, scores and comments, and a file in the Canvas
  gradebook import layout.
- Learners see instructor comments on the Lesson complete panel.
- Logic lives in `src/lib/gradebook/` (tested) and `src/server/gradebook.ts`.
- 136 unit tests and 18 end-to-end tests.
- Fresh-eyes review done. No cross-instructor access found. Fixed: a second sign-in with a
  classmate's email replaced a finished grade, the Canvas file exported partial scores, a comment
  alone created a score override, zero-point Free Responses stuck in the queue, focus loss after
  saving a grade, repeated labels.

Deferred from the Stage 3 review:

- `Attempt.score` is rewritten outside a transaction by grading and by the player. The gradebook
  and the player both compute totals live, so nothing reads a stale value today. Add a
  transaction with a per-attempt lock before LTI grade passback (Stage 7) reads the column.
- Check the Canvas import file against a real Canvas course in Stage 5.
- A manual score above the points stays when the instructor later lowers the points.

Gradebook rules worth knowing:

- People are matched by email (lower case). A learner who opens the link in a second browser
  shows as one row with a note.
- The newest completed attempt is the grade of record. A retake replaces the score once the
  learner finishes the retake. An attempt in progress counts only when nothing is finished.
- Instructor previews never show.
- Answers to removed interactions stay stored and are left out of scores.
- CSV cells that start with =, +, - or @ get a leading apostrophe, so a spreadsheet never runs
  learner text as a formula.
- The Canvas file leaves the score empty for a learner who has not finished or still waits on a
  grade, so an import never lowers a Canvas grade.
- The Canvas file puts the learner email in SIS Login ID. Canvas matches rows by ID, SIS User ID
  or SIS Login ID, so the match depends on how the school sets login IDs. Stage 5 adds matching
  against a Canvas gradebook export.

Stage 4, Trails:

- A Trail is a sequence of sections with one combined score. Section types: text page, video
  lesson, quiz, discussion, reflection. In the database a section is a `TrailLeg`.
- Dashboard: "Your Trails" with create, edit, grades, preview and remove.
- Trail editor at `/dashboard/trails/[id]`: add, reorder and remove sections, write text pages
  (rich text with math), pick a video lesson, open the question editor for quiz, discussion and
  reflection sections, mark a section as practice, publish, share link.
- One Trail setting, "Complete sections in order": each section opens after the one before.
- Quiz, discussion and reflection sections keep their questions in a lesson with no video
  (`Lesson.kind = QUESTIONS`, `Interaction.clipId` null). Answers, attempts, grading, retakes
  and the gradebook work the same as inside a video lesson. Their editor is
  `src/components/editor/question-set-editor.tsx` (no timestamps, no jumps, reorder buttons).
- Learner page at `/t/[slug]`: join once, section list with status, the combined score, and
  the current section. Quiz questions show one at a time with Back, Next and a review step.
- Trail grades at `/dashboard/trails/[id]/grades`: one row per learner, one column per section,
  the combined score, a per-learner CSV and a Canvas import file. Each column links to that
  section's own gradebook for answers, manual grades and comments.
- Logic lives in `src/lib/trail/` (tested), `src/server/trails.ts` (instructor side) and
  `src/server/trail-play.ts` (learner side).
- Migration `trail_sections`: adds `Lesson.kind`, makes `Interaction.clipId` optional. No new
  tables.
- 157 unit tests and 23 end-to-end tests.
- Fresh-eyes review done. No critical or high findings, no cross-instructor access and no
  answer leaks. Fixed: one shared rule (`lessonAvailable`) decides if a section is ready, so
  the learner page and the grades grid agree. A question set with no questions shows as "Not
  available". The server refuses answers to a locked question section (`questionsOpenFor`).
  A learner joins a Trail only on the Trail page. The text page limit applies to the cleaned
  text. Moving to another section moves focus to the section heading. The join form explains
  blocked cookies. Removal warnings tell the truth about grades. Retake wording is accurate.

Trail rules worth knowing:

- The Trail score is a sum of points: earned points across the sections that count, out of the
  points possible in those sections. Text pages and discussions carry no points.
- A section is done when the learner marks a text page as read, or finishes an attempt at the
  section's lesson or questions. Each section uses the newest finished attempt.
- A practice section must still be finished. Its points stay out of the score.
- A section whose lesson was removed or returned to draft shows as "Not available". It carries
  no points and never blocks the sections after it.
- Publishing a Trail needs at least one section, text on every text page, a published lesson
  on every video section and at least one question in every question section.
- Trail grades list the learners who joined the Trail. A person who took a section's video
  lesson by its own link and never joined the Trail is left out. One who did join gets credit
  for that lesson work (matched by email).
- Removing a section or a Trail archives its questions when real learners answered them and
  deletes them otherwise. Video lessons always stay on the dashboard.
- The Canvas file leaves the score empty until the learner finishes every section and nothing
  waits for grading.
- Locking hides a locked section's content and questions. A video lesson that is also shared
  by its own link stays reachable by that link.

### Stage 5: Canvas without admin help

- Canvas connection (`/dashboard/canvas`, linked from the dashboard header). The instructor pastes
  a personal Canvas access token. Switchback checks the token with Canvas, stores the token
  encrypted and never shows the token again. Disconnect deletes the token.
- Send to Canvas, in the Share tab of a lesson and in the Trail editor. Pick a course, an optional
  module, graded or ungraded (asked every time) and publish now or later. Switchback creates a
  Canvas page with the activity embedded. Graded also creates a no-submission assignment worth the
  activity's points. Each send is listed with links to the Canvas page and the gradebook column.
- Send grades to Canvas, on the lesson grades screen, the Trail grades screen and beside each
  graded send. Scores go to the gradebook column for learners whose email matches a Canvas
  student (email or login name). Unfinished work and work waiting on a manual grade are held
  back. Unmatched learners are listed for hand entry. The column's points follow the activity.
- Embed code now exists for Trails too. Embed code includes a plain "open in a new tab" link.
- Only learner pages (`/l/*`, `/t/*`) load inside a frame on another site. Every other page
  sends `frame-ancestors 'self'`.
- The Trail join form offers a new-tab link when the browser blocks the cookie.
- Logic in `src/lib/canvas/canvas.ts` (tested). Server in `src/server/canvas.ts`.
- No migration. `CanvasConnection` and `CanvasPush` existed since Stage 0.
- 167 unit tests and 26 end-to-end tests. The Canvas tests run against a stand-in Canvas server
  (`e2e/support/fake-canvas.mjs`).

- Fresh-eyes review done. No critical findings. Token handling, the address check, ownership
  checks and the frame rule came back clean. Fixed: an email used by more than one sign-in is
  held back from Send grades and listed for review (learners type their own email). A send is
  tied to its Canvas site. Switchback watches the Canvas grading job and reports "recorded" or
  "still recording". The record of a send is written right after the page exists. Links from
  Canvas are kept only when they point at the connected site. A cut-off roster is an error.
  Focus moves into and out of the send form.

Canvas rules worth knowing:

- Canvas grades only a published assignment. Publish the column in Canvas before Send grades.
- Send grades overwrites the Canvas score with the Switchback score for matched learners.
- Removing a record in Switchback changes nothing in Canvas.
- A school with its own Canvas domain needs the host in `CANVAS_EXTRA_HOSTS`.

Open items from Stage 5:

- Real Canvas is unreachable from the cloud session and CI. The owner must test against
  usu.instructure.com: connect, send, embed in each browser (Chrome, Safari, Firefox), send grades.
- A Trail inside a Canvas frame depends on a partitioned cookie. Where the cookie is blocked,
  the learner opens the Trail in a new tab.
- Canvas API terms ask apps with many users to use OAuth and not pasted tokens. Fine for one
  owner. Before other instructors join, move to LTI (Stage 7) or a Canvas developer key.
- Send to Canvas embeds the address of the site you are on. A send from a Vercel preview address
  points Canvas at the preview. Send real course content from the production address.
- Learners type their own email. A learner who types a classmate's email also affects the
  gradebook and the CSV. LTI launches (Stage 7) remove this.
- Editor pages load the full gradebook only to read the points possible. Slow for big classes.
- The grades report is announced when inserted. Several sends to one course share link names.
- The embed has a fixed height (760 for a lesson, 900 for a Trail). No auto-resize.

### Stage 6: SCORM 1.2 export

- Download SCORM package (.zip) in a lesson's Share tab and in the Trail editor, with
  click-by-click Canvas steps. Published work only.
- The package is a thin wrapper: `imsmanifest.xml` plus one launcher page. The launcher finds
  the LMS, frames the live lesson or Trail and passes the score to the LMS. Answers stay in
  Switchback, so the Switchback gradebook keeps working. Later edits need no new upload.
- Students start with the name from the LMS and no form. Their gradebook row has no email.
- The score reaches the LMS as a percent (0 to 100) once the lesson or the whole Trail is
  finished, and again each time the student opens the activity. An unfinished activity reports
  "incomplete" and no score.
- Opened outside an LMS, the launcher says no gradebook is connected and the usual form shows.
- Logic in `src/lib/scorm/` (tested, and a standard unzip tool reads the package back).
- No migration. 174 unit tests and 30 end-to-end tests. The SCORM tests load the real launcher
  from the downloaded package inside a stand-in LMS page.

- Fresh-eyes review done. No critical findings. The zip, the escaping, the message checks and
  the server side came back clean. Fixed: a sign-in kept by the browser is used only for the
  LMS student it was made for (a hash of the LMS ID sits beside the sign-in), so on a shared
  computer one student's score never reaches another student's record. A new learner is made
  once per visit at most, so blocked storage cannot loop. Unfinished work never sets a finished
  LMS record back to incomplete. Polling pauses in a hidden tab and stops after a finished
  score. The launcher has a main landmark and a heading.

SCORM rules worth knowing:

- SCORM scores are reported by the student's browser. This is how SCORM works everywhere. A
  determined student might alter a score. LTI (Stage 7) reports server to server.
- A manual grade given after the student finished reaches Canvas the next time the student
  opens the assignment. Until then, adjust the grade in Canvas by hand if timing matters.
- A new device or a private window starts a fresh attempt for a SCORM student. Canvas keeps
  the earlier score until the new attempt is finished.
- The package holds the site address from the moment of download. Download from production.

Open items from Stage 6:

- With cookies blocked inside the LMS frame, a Trail in a package falls back to the join form,
  and the automatic start leaves a name-only row with no work in the Trail grades.
- `scormEnter`, `joinLesson` and `joinTrail` create learner rows with no rate limit. Review in
  Stage 11.
- Learners with no email always show as unmatched in Send grades. Correct, since SCORM carries
  their score.
- Untested against real Canvas. The owner uploads a package to a sandbox course and checks the
  gradebook.

Open items from Stage 4:

- The Trail page reads the learner from the cookie only. A browser that blocks the cookie
  inside the Canvas iframe sees the join form again. Test in a real Canvas page in Stage 5.
- `TrailAttempt.score`, `maxScore` and `completedAt` are not written. Scores are computed live.
  Stage 7 (grade passback) decides what to store.
- Trails have no folders, no copy and no colleague copy link yet.
- Answers in an archived question set (section or Trail removed) have no screen. The rows
  stay in the database. A read-only grades screen for archived sets is not built.
- A video lesson inside a locked section stays reachable by the lesson's own link. Finishing
  a section with no answers still unlocks the next one. Both are by design for now.
- `addLeg` has no lock, so two fast clicks might give two sections the same position.
- Two learner rows under one email: the learner page reads one row, the grades grid merges
  by email.
- Owner-only server actions for video lessons (`saveLesson`, `addClip`, `moveInteraction`)
  do not refuse a questions lesson. The screens never call them this way.

### Stage 7: Canvas LTI 1.3

Built in-house on `jose`, with no LTI library.

- Tool key: an RSA key pair made on first use. The private half is stored encrypted in `LtiKey`.
  The public half is served at `/api/lti/jwks`.
- Routes under `/api/lti/`: `login` (the LMS asks to sign in), `launch` (the LMS posts the signed
  ID token), `deeplink` (the picker's answer), `jwks`, `config.json` (settings a Canvas admin
  loads into a developer key). These routes load inside the LMS frame. Every instructor page
  still refuses a frame.
- A launch is accepted only when the signature (platform keys), issuer, audience, one-time state
  (10 minutes, names the platform) and nonce all check out.
- Students: found or created by platform plus LTI user ID, name and email from the launch, signed
  in with the learner cookie and a token handed over after `#` in the address for browsers that
  block the cookie. No join form.
- Teachers, assistants and admins: a preview learner (`staff:<LTI user ID>`). No score is sent and
  the work stays out of the gradebook.
- Deep Linking: the instructor opens the tool from the Canvas assignment screen and picks one
  published lesson or Trail. Switchback finds the instructor by the email Canvas sends, matched
  to the sign-in email or the "email in the LMS" saved on `/dashboard/lti` (`User.lmsEmail`).
- Scores (AGS): sent when a student finishes a lesson or a whole Trail, when an instructor grades,
  on each launch and from the "Send scores to the LMS now" button on both grades pages. Work that
  waits on a manual grade goes out as `PendingManual`, then again as `FullyGraded`. Every send is
  a `GradeSync` row. An unchanged score is never sent twice.
- `/dashboard/lti`: admin steps and addresses, register an LMS (Canvas needs a name and client ID
  only), remove an LMS, save the LMS email. `LTI-SETUP.md` is the guide for the Canvas admin.
- Test platform: `e2e/support/fake-lti.mjs` signs launches, checks the tool's signatures, hands out
  access tokens and records scores and Deep Linking answers.

Stage 7 fresh-eyes review. Fixed: a student with a school-wide teaching role was treated as a
preview (the course role decides now), a Trail launch in a browser that blocks the cookie fell
back to the join form (the token signs the learner in again, or a new-tab link shows), two syncs
at once left a stale score (the score is re-read after a send), the sign-in step wrote a row per
request (the state is a signed token and a row is written only after a verified launch), ID
token checks tightened (`exp`, `iat`, several audiences), a faint focus ring on the picker, field
names in form errors, repeated failure rows.

Open items from Stage 7:

- The access-token request sends `aud` as the registered token address
  (`https://sso.canvaslms.com/login/oauth2/token`). Confirm against a real Canvas key. When Canvas
  refuses, scores fail with "refused to give access" on the grades page.
- The sign-in state is not tied to the browser by a cookie (the LMS frame often blocks cookies).
  A student who tricks a classmate into posting the student's own unused launch gets the
  classmate's work under the student's name. Consider the LTI platform-storage flow in Stage 11.
- The learner token travels after `#` in the address for one page load and lasts 180 days.
  Consider a short one-time code in Stage 11.
- "Not you?" on a lesson opened from the LMS leads to the share-link form. Work done after that
  is not tied to the LMS student. Hide the link for LMS learners.
- An LMS with learners is never removable and has no off switch. `lmsEmail` is not verified.
- Any https host is accepted for platform addresses and line items (no private-range block).
- No rate limit on `/api/lti/login`.
- `TrailAttempt.score` stays unwritten. LTI scores are computed live.

Not tested against a real Canvas yet. A Canvas admin must create the developer key and install
the tool first (see `LTI-SETUP.md`).

### Stage 8: AI question drafts

The lesson editor has an "AI drafts" section (video lessons only).

- Source: the captions of each video part, inside its trim, as timestamped lines of about 15
  seconds. A lesson with no captions gets a plain note. A transcript over 120,000 characters is
  refused, never cut short.
- Options: number of questions (1 to 12), question types (Multiple Choice, Check All That Apply,
  Fill in the Blank, Free Response) and an optional focus note. The prompt lists the questions
  already on the timeline so new ones land elsewhere.
- Free path: "Copy the prompt", paste it into a Claude chat, paste the answer back, "Import
  drafts". Works with no key and costs nothing.
- One-click path: shown only when `ANTHROPIC_API_KEY` is set. Calls `claude-opus-5-5` through the
  official SDK (`effort` medium, server-side fallbacks on). Limit per instructor:
  `AI_DRAFTS_DAILY_LIMIT` runs in 24 hours (default 20), counted in `AiDraftRun` with token use.
- Both paths share one prompt and one parser (`src/lib/ai/drafts.ts`). The parser reads JSON
  inside a code fence or prose, escapes all text, checks each item with the editor's own
  validation and reports each dropped item with a reason.
- Review list: drafts are stored in `Lesson.aiDrafts` (Zod on read and write, up to 40). Each
  draft shows the question, choices, answers, grading guide and the text shown after answering.
  "Add to lesson", "Add and edit" (opens it in Build) or "Discard". Learner pages never read
  drafts.
- Privacy: only the lesson title and captions go to Claude. No learner data.
- Tests: 17 unit tests, 3 e2e tests against `e2e/support/fake-anthropic.mjs`.

Fresh-eyes review: no High findings. Fixed: the review list went stale after a visit to another
section (the panel now stays mounted), SDK timeout plus retry ran past the page limit (one try,
240 seconds), the daily limit check was open to parallel requests (now under a per-instructor
database lock), question times landed up to 30 seconds early (15 second lines and clearer
placement wording), failed calls counted toward the limit, loose handling of a cut-off answer,
one bad stored draft hid the whole list, stored configs re-checked on read, SDK debug logging
blocked, test URL limited to localhost, button names and a spoken "Claude is drafting" notice.

Open items from the review (Stage 11): two browser tabs editing the same review list lose an
update (last write wins); if removing a draft fails right after "Add to lesson", a second click
adds the question twice; no site-wide spend cap (set a spend limit on the Anthropic key).

Not proven: a call to the real Anthropic API (no key in this environment), and how long a real
run takes against the 300 second page limit on Vercel.

### Stage 9: captions, transcript and the accessibility audit

Captions and transcript (learner lesson page and Trail video sections):

- "Captions under the video": a caption line below the player, off until the learner turns it
  on, remembered in the browser. Nothing is drawn over the player. The player's own caption
  button keeps working.
- "Show transcript": every caption line with its time. Search ignores case and accents and
  marks matches. Picking a line moves the video. The line being spoken is marked and kept in
  view ("Follow the video").
- A language picker shows when a lesson has caption files in more than one language.
- The transcript follows the skip-ahead rule: with skipping off, a line past the furthest point
  watched is refused with a plain message. Lines stay readable.
- Lines outside the trim or inside a skipped segment are left out.
- Both follow the existing lesson settings "Offer captions" and "Show the searchable
  transcript". Captions load after the page, through `loadTranscript`.
- Share shows a note when a video part has no caption file. Publishing still works.
- Code: `src/lib/player/transcript.ts` (tested), `getTranscript` in `src/server/play.ts`,
  `src/components/player/transcript-panel.tsx`.

Accessibility audit (WCAG 2.1 A and AA):

- Automated: `e2e/a11y.spec.ts` runs axe on every public, learner and instructor screen and
  checks that each screen fits a 320 pixel wide viewport with no sideways scrolling.
- Manual: a code review of keyboard access, focus order, focus visibility, headings, errors,
  status messages, reflow, contrast, language and media alternatives.
- Fixed: red text on a red tint below 4.5:1, toolbar buttons whose names did not hold their
  visible text, header, editor tabs, editor grid and file picker overflowing at 320 pixels, no
  focus or announcement after "Start lesson" and "Retake lesson", focus lost after deleting a
  lesson, folder, Trail, video part or LMS, score tables not scrollable by keyboard, answer
  feedback announced twice, fill-in-the-blank inputs with no sentence context, timeline markers
  with the same name.
- Playback engine fix found by the review: with skipping off, a seek that landed up to 2 seconds
  past the furthest point watched passed a question without opening it. The question now opens.

Open items (Stage 11):

- Question form errors in the editor show in one alert and are not tied to the failing field.
- Adding an image in the rich text editor uses chained browser prompts.
- With skipping off, learners read the whole transcript ahead of the video. Owner decision.
- The audit ran in Chromium with axe and by code review. No screen reader session (NVDA,
  JAWS, VoiceOver) and no Safari run happened here.

### Stage 10: class notes (social video annotation)

Learner side (video lesson page, under the video and the transcript):

- "Class notes": a learner posts a note or a question pinned to the current video time. Notes
  list in video order. "Go to 0:42" moves the video and follows the skip-ahead rule.
- Replies (one level), upvotes (not on your own post), a "Mention a classmate" picker and a
  "Mentions you" badge. The list refreshes every 30 seconds.
- A learner deletes their own post, with a confirm step on the page. A note that others replied
  to stays, because the replies are their work and their points. The instructor removes those.
- Classmates see a first name and last initial ("Maria G."). Full names, emails and learner IDs
  never reach another learner's browser.
- Limits: 2,000 characters, 3 seconds between posts, 200 posts per learner and 5,000 per lesson.
- Nothing is drawn over the player.

Instructor side (lesson editor):

- Settings, "Class notes": turn notes on, set points and the target (notes needed, replies
  needed). All or nothing, quantity only.
- New "Class notes" section: every post with full names, Hide and Show, Remove, reply as
  Instructor, the roster with each learner's counts and points.
- Groups: with none, the whole class shares one set of notes. With groups, each learner picks one
  once and sees only that group's notes plus posts made for everyone (instructor replies follow
  the note's group, and posts made before any group existed stay visible to all). The instructor
  moves learners in the roster. A group with posts is not removable.
- "Where learners got stuck": 30-second windows ranked on the site, questions weighted three
  times a note, plus one per upvote. No AI needed.
- AI confusion report: "Copy the report prompt (free)" for the instructor's own Claude chat, and
  "Write the report with Claude" when the site has an API key. Names, emails and mentions are
  removed first. The report shows once and is never stored. One-click runs share the daily limit
  with question drafts (`runClaude` in `src/server/ai-drafts.ts`).

Scores:

- Participation points are part of every total: the player, the gradebook (with a "Class notes"
  line and a CSV column), Canvas CSV and Send grades, Trails, LTI score sync and the SCORM score.
  One helper feeds them all (`src/server/notes-score.ts`, `attemptTotals` third argument).
- A hidden or removed post stops counting at once. Stored attempt totals are rewritten and the
  LMS score is sent again.

Data: `Annotation`, `AnnotationVote`, `Group`, `GroupMember` (migrations `class_notes` and
`class_notes_replies`, row level
security on, every learner row cascades on learner delete). Settings: `notesEnabled`,
`notesPoints`, `notesTargetNotes`, `notesTargetReplies`.

Code: `src/lib/notes/notes.ts` (tested), `src/server/notes.ts`, `src/server/notes-score.ts`,
`src/app/l/[slug]/note-actions.ts`, `src/app/dashboard/note-actions.ts`,
`src/components/player/notes-panel.tsx`, `src/components/editor/notes-admin.tsx`,
`e2e/notes.spec.ts`.

Fixed after the Stage 10 review: replies turning into top-level notes after a delete, points of
reply authors not refreshed after a hide or removal, points for nothing with both targets at
zero, name removal blanking ordinary words ("will", "may") and missing short names, the mention
picker and the roster group picker acting on every arrow key, post limits open to parallel
requests, a double click on "Join group", a group removed while a note lands in it, a stale
refresh hiding a new post, focus lost after a reply, preview upvotes in real counts, an email
typed as a name shown to classmates, browser confirm dialogs inside the LMS frame.

Not proven: a real Claude API call for the report, real Canvas score sync after a post.

Open items (Stage 11):

- The AI report sends student writing (names removed) off the site. The owner checks USU policy
  before using it with a real class.
- Name removal is pattern matching. A nickname or a name the roster does not hold stays in the
  text.
- The gradebook adds up one person's posts across sign-ins with the same email. The learner's own
  panel, LTI and SCORM count per sign-in. LTI learners have one sign-in, so this touches
  share-link learners only.
- Stored attempt totals (read by SCORM) refresh when a post is added, hidden or removed. They do
  not refresh when the instructor changes the points or target, or when a learner record is
  deleted. The gradebook, Canvas and LTI compute live. A SCORM learner gets new points on the
  next open of the lesson.
- A learner moved to another group no longer sees their old notes. They still count.
- Anyone with the share link is able to fill the 5,000 post limit of a lesson. Rate limits come
  in Stage 11.
- The 30 second refresh reloads the whole list.
- No email or push notice for a mention. The badge shows on the next visit.
- Notes are for video lessons only, not Trail quiz sections.

### Stage 11: hardening and deploy

Built (2026-12-12):

- Rate limits in Postgres (`RateLimit`, hashed keys, fails open): join forms and SCORM entry
  (2,000 per 10 minutes per address), sign-in (20 per 15 minutes per address, 5 per email),
  LTI login (600 per minute per address), discussion posts (20 per minute per learner), backups
  (6 per hour), learner deletions (60 per hour).
- Sign-in: Google only in production unless `EMAIL_SERVER` is set. The form gives the same answer
  for every address. A direct post to the Auth.js email endpoint is refused.
- Preview builds skip migrations and the demo seed unless `PREVIEW_HAS_OWN_DATABASE=1`.
- Backup: Dashboard, Data and backup, Download a backup (`/dashboard/backup`). One JSON file with
  the instructor's lessons, Trails, learners, answers, scores, posts and notes. No secrets.
- Learner record search and deletion on the same page (FERPA). Covers LMS students who opened a
  link and never started, and learners with no rows left.
- Public privacy notice at `/privacy`, linked from the home page, sign-in and both join forms.
- "Start as someone else" is hidden for learners who arrive from an LMS.
- LTI: LMS addresses must be public hosts (`isPublicHost`), an off switch per LMS, a 24 hour
  sign-in for LMS learners with an "open from your course again" message when it ends, and a
  signing key that survives an `ENCRYPTION_KEY` rotation.
- Keep-alive GitHub workflow (daily call to `/api/health`).
- `LAUNCH.md`: the owner's checklist (Google sign-in, preview database, secret rotation, backups).

Checks: lint, typecheck, 246 unit tests, build, 56 end-to-end tests (axe on `/privacy` and
`/dashboard/data`, 320 pixel reflow on both).

Fresh-eyes security review (subagent): 17 findings. Fixed: LMS token swapped for a 180 day
cookie, Auth.js endpoint bypassing the sign-in limit, unbounded limiter rows on sign-in, learner
rows no instructor was able to find or delete, a delete that reached another instructor's rows,
the expired LMS session leading to an unlinked record, sign-in timing, a join limit too low for a
large lecture, the limiter failing open after a failed sweep, IPv6 and trailing-dot gaps in the
host check, a turned-off LMS shadowing an active one, focus loss in the delete question, a test
that depended on the clock hour.

Not fixed, by choice:

- `signInEmail` counts per email, so a stranger is able to hold an instructor's email sign-in at
  "too many" (5 posts every 15 minutes). Production uses Google, where this does not apply.
- Limits by address trust Vercel's headers. On another host a caller could pick its own bucket.
- Any instructor on the allowlist is able to turn an LMS off for everyone (same model as add and
  remove). One instructor today.
- The backup is built in memory. Not tested with a full term of data on Vercel.
- `npm audit --omit=dev`: 8 high advisories (nodemailer through Auth.js, `effect` and
  `deepmerge-ts` through the Prisma CLI). None is reachable: recipients are allowlisted and the
  CLI runs at build time only. No fix is published for nodemailer under Auth.js.
- OIDC state is not bound to the browser. `lmsEmail` is unverified. AI drafts two-tab edges.
  Stored attempt totals are not refreshed when settings change. Editor form errors are not tied
  to fields.

Production: not deployed. Merging to `main` runs the `hardening` migration (one new table, one new
column, additive) on the production database.

### Redesign and dashboard changes (owner request, 2026-12-12)

Built:

- New look on every screen with the Alpenglow colors. Blue marks things to press. Yellow marks
  where you are. Tokens live in `src/app/globals.css`. Dark appearance follows the device
  (`prefers-color-scheme`). No switch in the app.
- One top bar on every instructor page (`InstructorHeader`) with a Dashboard button in the same
  spot. A signed-in instructor gets the same button on learner and public pages (previews, copy
  links). Learners never see it.
- Dashboard: folders open and close like accordions (the choice is kept in the browser), lessons
  drag onto a folder, and each lesson has a More menu (Preview, Copy, Export, Move to, Remove).
  "Move to" in the menu is the keyboard and phone path for drag and drop.
- Lesson export and import. Export downloads `<title>.switchback.json` with video links, trims,
  skips, captions, questions, answers, feedback, jumps and settings. No learners, no scores, no
  row IDs. Import checks the file the same way the editor checks typed input and makes a draft.
  Limits: 4 MB a file, 60 imports an hour.
- Auto-save in the lesson editor. Trim, skips, settings and an open question save 1.2 seconds
  after the last change. A status line under the title reads "All changes saved", "Unsaved
  changes", "Saving…" or "Not saved" with the reason. Leaving the page with unsaved work asks
  first. New questions still use "Add to lesson". Trail question sets still use "Save changes".
- Design review with the apple-design skill: two passes on screenshots in light and dark. Fixes
  applied: duplicate "Back to" links removed, Trails list matches the lesson list, native
  controls take the brand color.

Checks: lint, typecheck, 258 unit tests, build, 59 end-to-end tests. Axe now scans the dashboard
with the new lesson panel and a More menu open, and 17 screens in the dark appearance.

Fresh-eyes review (subagent): 16 findings. Fixed: a failed remove that switched saving off, a
closed form dropping a change the server refused (the editor now saves first and asks before it
drops anything), a late save from one question overwriting the status of the next, two saves at
once, no retry after a network drop, the import origin check (crash on a bad header, wrong host
behind a proxy), a bad settings value in a file causing a server error, the size check trusting
a header, export reading stored JSON without its schema, imported captions skipping the caption
cleaner, focus lost after a folder rename, closed-folder state kept for deleted folders.

Not fixed, by choice:

- Lesson export has no rate limit. The gradebook CSV and SCORM downloads have none either. One
  lesson is not a bulk export.
- The home page and `/privacy` now wait on a session lookup for the Dashboard button, so they are
  no longer fully static.
- Trail question sets and the Trail editor still save with a button.

Not proven:

- Drag and drop with a finger. HTML drag does not start on most touch screens. Use More, Move to.
- Dark appearance in Safari and inside the Canvas frame.
- The design review cites judgment, not Apple's pages (the skill's reference files were not on
  this machine).

### H5P Interactive Video import (owner request, 2026-12-15)

Built:

- Import lesson on the dashboard also takes an `.h5p` file of the Interactive Video type.
- The browser opens the zip and sends only `h5p.json` and `content/content.json`, so the size of
  the package does not matter (limit 200 MB). The server translates them to a lesson file and
  runs the normal import checks. The result is a draft.
- What comes over: the YouTube or Vimeo address, Multiple Choice (one or several right answers),
  Single Choice Set, True/False, Fill in the Blanks, Free Text and Essay (as Free Response), Text
  (as Reflective Pause), https links, times and choice feedback.
- What does not: a video stored inside the file (the import is refused with the reason), drag and
  drop, mark the words, hotspots, the summary task, crossroads, jumps to another time, pictures
  stored inside the file, tips. Each left-out part is listed after the import, and the list stays
  on the dashboard for the browser tab until closed.

Checks: lint, typecheck, 268 unit tests, build, 60 end-to-end tests.

Fresh-eyes review (subagent): fixed an answer left visible to learners when a question had more
than 20 blanks, slow patterns on hostile text, one bad item stopping the whole import, HTML
entities in answers, a dead http link, a wrong right-answer in a Single Choice Set with an empty
first answer, focus on the report.

Not proven: a real H5P file. The format comes from the published H5P structure, and the tests use
packages built by hand. H5P's escaped `\/` and `\:` inside blanks are not handled.

## Next

Owner: click through the checklist, then approve the merge. Then `LAUNCH.md`. Stage 12 only when
asked.

## How to run

On your computer (needs Node 22 and Docker):

1. `cp .env.example .env`, then fill in `AUTH_SECRET`, `ENCRYPTION_KEY` (commands are in the file)
   and put your email in `INSTRUCTOR_EMAILS`.
2. `npm install`
3. `npm run db:up`
4. `npm run db:migrate`
5. `npm run db:seed`
6. `npm run dev`, then open http://localhost:3000

In a Claude Code cloud session: `npm ci && bash scripts/cloud-setup.sh`, then `npm run dev`.

Sign in during development: enter your email at `/signin`. The sign-in link prints in the terminal
running `npm run dev`. Paste the link into your browser.

Checks: `npm run lint && npm run typecheck && npm test && npm run build && npm run e2e`

## Known issues and open items

- Production runs at https://switchback2.vercel.app (Vercel project `switchback2`, branch `main`,
  merged 2026-12-10). The owner confirmed the embed code loads inside a Canvas page from this
  address (2026-12-11). Preview addresses sit behind the Vercel login wall and never load in
  Canvas. Do instructor work and copy embed codes on the production address.
- Production and preview builds share one Supabase database until the owner does step 2 of
  `LAUNCH.md`. Preview builds skip migrations until then.

- The demo video plays (owner confirmed on the Vercel preview, 2026-12-10).
- The real YouTube and Vimeo players are unreachable from the cloud session and from CI. Automated
  tests use the stand-in player. Real-player behavior (pause timing, seek-back, speed lock, Vimeo)
  needs a manual check after each deploy.
- Desktop puts the panel left of the video, while the page order for keyboards and screen readers
  is video first, panel second. Review in the Stage 9 audit.
- Interaction timestamps in the seed are evenly spaced placeholders, not matched to the narration.
- Production sign-in needs Google OAuth credentials from the owner (`LAUNCH.md` step 1).
- `npm audit`: reviewed in Stage 11 (see that section).

Deferred from the Stage 0 review:

- Magic links are consumed by one GET. University mail scanners (for example Microsoft Safe Links)
  open links ahead of the reader and burn the token. Add a confirm page with a button before
  production use (Stage 11 at the latest, sooner if sign-in emails go to a USU inbox).
- The sign-in form tells a visitor whether an email is on the instructor list and has no rate
  limit. Add throttling in Stage 11.
- "Exactly one of" rules (`DiscussionPost` author, `LtiResourceLink` target) and attempt number
  uniqueness are enforced in code, not by database constraints.
- Done in Stage 4: Trail quiz and reflection answers live in the `Response` table.
- An interaction's clip must belong to the same lesson. Check in the editor (Stage 2), along with
  jump targets pointing at real clips.

Fixed after the Stage 1 review: end-of-video skip bypass, interactions that never fired (skip
segments, trim edges, the natural end), a stuck screen when completion failed to save, one player
removing the next player's frame, background-tab seek-back loops, focus lost after the last
Continue, prompts not tied to their answer controls, math rendered inside attributes, false Vimeo
errors, zero-point outcomes, a "Not you?" link for shared computers.

Deferred from the Stage 1 review:

- The server trusts the browser for watch progress. A learner who calls the server directly is
  able to answer and complete without watching. Skip blocking is best-effort by design. Do not
  treat completion as proof of watching.
- No rate limit on joining a lesson or posting to a discussion. Add throttling in Stage 11.
- Email is unverified on share links, so a learner is able to type another student's email. LTI
  launches (Stage 6) carry a verified identity. The gradebook (Stage 3) should flag duplicates.
- The learner token is kept in sessionStorage as the iframe fallback and lasts 180 days with no
  revocation. Consider a shorter fallback token in Stage 11. It is signed with `AUTH_SECRET`
  directly, not a derived key.
- Poll results count every attempt, so a retake votes twice. Poll and discussion refresh reads the
  full list every 5 seconds per viewer.
- Anyone with a share link and any name is able to read classmates' names and posts in a discussion.
- Web Embed must reject the app's own host (editor check, Stage 2).
- Time-on-task loses up to 10 seconds per tab hide.
- Manual check on real YouTube: resume on a cued video with a start time.
- End-to-end tests leave learners in the test database and one assertion depends on test order.
