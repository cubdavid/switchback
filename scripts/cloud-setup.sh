#!/usr/bin/env bash
# Prepares a fresh Linux container (for example a Claude Code cloud session) that has
# PostgreSQL 16 installed as a system service. Idempotent and non-destructive.
# On your own computer use `npm run db:up` (Docker) instead.
set -u
cd "$(dirname "$0")/.."

service postgresql start >/dev/null 2>&1 || true
for i in 1 2 3 4 5 6 7 8 9 10; do pg_isready -q -h localhost && break; sleep 1; done

run_sql() { su postgres -c "psql -tAc \"$1\"" 2>/dev/null; }
[ "$(run_sql "SELECT 1 FROM pg_roles WHERE rolname='switchback'")" = "1" ] ||
  run_sql "CREATE USER switchback WITH PASSWORD 'switchback' CREATEDB"
for name in switchback switchback_test; do
  [ "$(run_sql "SELECT 1 FROM pg_database WHERE datname='$name'")" = "1" ] ||
    run_sql "CREATE DATABASE $name OWNER switchback"
done

if [ ! -f .env ]; then
  secret() { node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"; }
  sed -e "s|^AUTH_SECRET=\"\"|AUTH_SECRET=\"$(secret)\"|" \
      -e "s|^ENCRYPTION_KEY=\"\"|ENCRYPTION_KEY=\"$(secret)\"|" .env.example > .env
  chmod 600 .env
fi

npx prisma migrate deploy && npx tsx prisma/seed.ts
