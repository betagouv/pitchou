#!/usr/bin/env bash
set -eo pipefail

# Single repo, two deployed apps. PITCHOU_APP selects which one this container runs.
# Only instructeur runs the database migrations; admin shares the same database.
if [ "$PITCHOU_APP" = "admin" ]; then
  exec node apps/admin/build/index.js
fi

if [ "$PUBLIC_PITCHOU_ENV" = "staging" ]; then
  pnpm --filter @pitchou/database exec node --import tsx scripts/staging.ts migrate
else
  pnpm --filter @pitchou/database exec node --import tsx ./node_modules/knex/bin/cli.js migrate:latest --env production
fi
exec node apps/instructeur/build/index.js
