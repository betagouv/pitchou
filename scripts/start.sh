#!/usr/bin/env bash
set -eo pipefail

# Single repo, two deployed apps. PITCHOU_APP selects which one this container runs.
# Only instructeur runs the database migrations; admin shares the same database.
if [ "$PITCHOU_APP" = "admin" ]; then
  exec node apps/admin/build/index.js
else
  # STAGING_KEEP_DATABASE=true keeps a staging database restored by hand (a production copy).
  reset_staging=false
  if [ "$PUBLIC_PITCHOU_ENV" = "staging" ] && [ "$STAGING_KEEP_DATABASE" != "true" ]; then
    reset_staging=true
  fi
  if [ "$reset_staging" = "true" ]; then
    echo "Resetting staging database (drop + recreate public schema)…"
    pnpm --filter @pitchou/database exec node --import tsx scripts/wipe-schema.ts || echo "⚠ staging schema wipe failed (non-fatal)"
    echo "Emptying staging S3 bucket…"
    aws s3 rm "s3://$S3_BUCKET" --recursive || echo "⚠ staging S3 wipe failed (non-fatal)"
  fi
  pnpm --filter @pitchou/database exec node --import tsx ./node_modules/knex/bin/cli.js migrate:latest --env production
  if [ "$reset_staging" = "true" ]; then
    echo "Seeding staging data…"
    pnpm --filter @pitchou/database exec node --import tsx ./node_modules/knex/bin/cli.js seed:run --env staging || echo "⚠ staging seed failed (non-fatal)"
  fi
  exec node apps/instructeur/build/index.js
fi
