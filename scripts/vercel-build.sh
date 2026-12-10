#!/usr/bin/env bash
# Build step on Vercel (wired up as the "vercel-build" npm script).
# Applies pending migrations (never resets), optionally seeds the demo lesson, then builds.
set -euo pipefail

npx prisma generate
npx prisma migrate deploy

# Set SEED_DEMO=1 in Vercel to add or refresh the demo lesson at /l/demo. The seed only
# touches the demo lesson of the first INSTRUCTOR_EMAILS address and refuses to replace a
# demo lesson that has learner attempts: the build keeps that lesson and carries on.
if [ "${SEED_DEMO:-}" = "1" ]; then
  SEED_ALLOW_REMOTE=1 SEED_KEEP_ATTEMPTED=1 npx tsx prisma/seed.ts
fi

npx next build
