#!/usr/bin/env bash
# Build step on Vercel (wired up as the "vercel-build" npm script).
# Applies pending migrations (never resets), optionally seeds the demo lesson, then builds.
set -euo pipefail

npx prisma generate

# Only the production build changes the production database. A preview build migrates only when
# the Preview environment in Vercel has its own database and says so with PREVIEW_HAS_OWN_DATABASE=1
# (see DEPLOY.md). Outside Vercel (VERCEL_ENV unset) the script migrates as before.
if [ "${VERCEL_ENV:-production}" = "production" ] || [ "${PREVIEW_HAS_OWN_DATABASE:-}" = "1" ]; then
  npx prisma migrate deploy
else
  echo "Preview build: migrations skipped (no separate preview database is set up)."
fi

# Set SEED_DEMO=1 in Vercel to add or refresh the demo lesson at /l/demo. The seed only
# touches the demo lesson of the first INSTRUCTOR_EMAILS address and refuses to replace a
# demo lesson that has learner attempts: the build keeps that lesson and carries on.
if [ "${SEED_DEMO:-}" = "1" ] && { [ "${VERCEL_ENV:-production}" = "production" ] || [ "${PREVIEW_HAS_OWN_DATABASE:-}" = "1" ]; }; then
  SEED_ALLOW_REMOTE=1 SEED_KEEP_ATTEMPTED=1 npx tsx prisma/seed.ts
fi

npx next build
