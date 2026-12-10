# Progress

Last updated: 2026-12-10, end of Stage 0.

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

## Next

Stage 1, learner player. Task list is in `PLAN.md` under "Stage 1 tasks".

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

- The demo video ID (`x1SgmFa0r04`, NASA Goddard, "A Year in the Life of Earth's CO2") was not
  verified from the cloud session because YouTube is unreachable there. If the video does not
  play, change `DEMO_VIDEO` in `prisma/seed.ts` and re-run `npm run db:seed`.
- Interaction timestamps in the seed are evenly spaced placeholders, not matched to the narration.
- Production email for magic links is not set up. Needs an SMTP provider with a free tier before
  Stage 11. Google sign-in needs OAuth credentials from the owner.
- The lesson page is a preview (plain embed plus a list of interactions). The player is Stage 1.
- `npm audit` reports advisories in dev dependencies. Review in Stage 11.

Deferred from the Stage 0 review:
- Magic links are consumed by one GET. University mail scanners (for example Microsoft Safe Links)
  open links ahead of the reader and burn the token. Add a confirm page with a button before
  production use (Stage 11 at the latest, sooner if sign-in emails go to a USU inbox).
- The sign-in form tells a visitor whether an email is on the instructor list and has no rate
  limit. Add throttling in Stage 11.
- Scores are `Float`. Round in one place (the grading module, Stage 1) to two decimals.
- "Exactly one of" rules (`DiscussionPost` author, `LtiResourceLink` target) and attempt number
  uniqueness are enforced in code, not by database constraints.
- Share-link learners need a resume token column on `Learner` (Stage 1, additive).
- Trail quiz and reflection legs need a queryable answers table (Stage 4).
- An interaction's clip must belong to the same lesson. Check in the editor (Stage 2), along with
  jump targets pointing at real clips.
