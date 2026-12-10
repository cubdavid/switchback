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
- 16 unit tests (Vitest), 5 end-to-end tests (Playwright), GitHub Actions CI.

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
- Colors are a placeholder alpenglow palette. Waiting on the Alpenglow Education hex codes.
- Production email for magic links is not set up. Needs an SMTP provider with a free tier before
  Stage 11. Google sign-in needs OAuth credentials from the owner.
- The lesson page is a preview (plain embed plus a list of interactions). The player is Stage 1.
- `npm audit` reports advisories in dev dependencies. Review in Stage 11.
