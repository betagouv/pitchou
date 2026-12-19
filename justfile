set dotenv-load

# Run a TypeScript file via tsx (from the repo root)
tsx := "node --import tsx"

# Run the knex CLI inside the database package (TS knexfile + migrations/seeds, cwd = libs/database)
knex := "corepack pnpm --filter @pitchou/database exec node --import tsx ./node_modules/knex/bin/cli.js"

# Run a binary inside the instructeur app (cwd = apps/instructeur)
instructeur := "corepack pnpm --filter @pitchou/app-instructeur exec"

# Run a TypeScript file via tsx inside the worker package (cwd = libs/worker)
worker := "corepack pnpm --filter @pitchou/worker exec tsx"

# Run a binary inside the admin app (cwd = apps/admin)
admin := "corepack pnpm --filter @pitchou/app-admin exec"

# Run a binary inside every app (cwd = each apps/*, sequentially)
all := 'corepack pnpm --filter "./apps/*" exec'

# Compose files for the dev stack. The override is local-only (gitignored), so
# it is added only when present — mirroring docker's default auto-merge.
compose-dev := if path_exists(justfile_directory() / "compose.dev.override.yml") == "true" { "-f compose.dev.yml -f compose.dev.override.yml" } else { "-f compose.dev.yml" }

# Compose files for the test stack, with the same optional local override.
compose-test := if path_exists(justfile_directory() / "compose.test.override.yml") == "true" { "-f compose.test.yml -f compose.test.override.yml" } else { "-f compose.test.yml" }

# List available recipes
default:
    @just --list

# List all buckets of the account (checks creds + endpoint)
aws-buckets:
    aws s3api list-buckets

# List the current bucket files recursively ($S3_BUCKET)
aws-ls:
    aws s3 ls "s3://$S3_BUCKET" --recursive

# Remove an object from the bucket (e.g. just aws-rm test-uploads/abc-123)
aws-rm KEY:
    aws s3 rm "s3://$S3_BUCKET/{{KEY}}"

# Configure $S3_BUCKET for browser uploads from the given site origins
# e.g. just aws-bucket-setup http://localhost:5173 http://localhost:5174
aws-bucket-setup +ORIGINS:
    corepack pnpm --filter @pitchou/server exec node scripts/setup-bucket.ts {{ORIGINS}}

# Show total size and file count of the bucket
aws-usage:
    @aws s3 ls "s3://$S3_BUCKET" --recursive --summarize | tail -n 2 | awk '/Total Objects/ {print "Fichiers : " $3} /Total Size/ {cmd="numfmt --to=si --format=%.1f --suffix=B " $3; cmd | getline s; close(cmd); print "Taille   : " s}'

# Build every app (CI build job)
build:
    {{ all }} vite build

# Run the fast static checks (format, lint, types, svelte-check).
check: sync check-format check-lint check-types check-svelte

# Check formatting without modifying files
check-format:
    corepack pnpm exec oxfmt --check .

# Lint JavaScript, TypeScript, and Svelte script blocks
check-lint:
    corepack pnpm exec oxlint --max-warnings 0 .

# Check Svelte components (CI svelte-check job), per app
check-svelte: sync
    {{ all }} svelte-check --fail-on-warnings

# Check TypeScript / JSDoc types across every workspace package
check-types: sync
    corepack pnpm -r exec tsc

# Fail if any .svelte/.ts file exceeds the max line count (default 200)
check-file-length MAX="200":
    {{ tsx }} scripts/check-file-length.ts --max {{ MAX }}

# Run all CI checks (check + build + tests). Use before pushing.
ci: check check-file-length build test

# Wipe the whole DB (drop + recreate the public schema, also clears migration history) and the whole S3 bucket
data-clear:
    psql "$DATABASE_URL" -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
    aws s3 rm "s3://$S3_BUCKET" --recursive

# Roll back the last applied migration
db-migrate-down:
    {{ knex }} migrate:down --env docker_dev

# Apply all pending migrations
db-migrate-latest:
    {{ knex }} migrate:latest --env docker_dev

# Apply pending migrations
db-migrate-up:
    {{ knex }} migrate:up --env docker_dev

# Reset the DB and the S3 bucket from scratch: wipe everything, replay migrations, then insert seeds
data-reset: data-clear db-migrate-latest data-seed

# Insert dev data into the DB and S3 buckets
data-seed:
    {{ knex }} seed:run --env docker_dev

# Show table sizes
db-size:
    psql "$DATABASE_URL" -c "SELECT relname, pg_size_pretty(pg_total_relation_size(relid)) AS total FROM pg_catalog.pg_statio_user_tables ORDER BY pg_total_relation_size(relid) DESC;"

# Run both apps; public URLs and reverse-proxy origins come from .env
dev:
    @printf 'Instructeur: %s\nAdmin: %s\n' "${PUBLIC_SITE_URL_PITCHOU:-http://localhost:5173}" "${PUBLIC_SITE_URL_ADMIN:-http://localhost:5174}"
    corepack pnpm --parallel --filter "./apps/*" exec vite dev

# Run the instructeur app on loopback :5173, using its configured public URL
dev-instructeur:
    {{ instructeur }} vite dev

# Run the admin app on loopback :5174, using its configured public URL
dev-admin:
    {{ admin }} vite dev

# Stop the Docker containers
docker-down:
    docker compose {{ compose-dev }} down

# Follow Docker logs in real time
docker-logs:
    docker compose {{ compose-dev }} logs -f

# Restart the Docker containers (useful after a config change)
docker-restart:
    docker compose {{ compose-dev }} restart

# Stop the test containers
docker-test-down:
    docker compose {{ compose-test }} down

# Start the test containers (Postgres + rustfs S3) for integration and e2e tests
docker-test-up:
    docker compose {{ compose-test }} up -d --wait --wait-timeout 90

# Run the support Docker containers (Postgres + pgadmin + rustfs S3)
docker-up:
    docker compose {{ compose-dev }} up

# Reformat the code with Oxfmt
format:
    corepack pnpm exec oxfmt --write .

# Generate SvelteKit types for every app
sync:
    {{ all }} svelte-kit sync

# Generate all types (database + Démarche Numérique)
generate-types: generate-types-db generate-types-ds

# Generate types from the database schema (connection + output configured in .kanelrc.cjs)
generate-types-db:
    kanel -c .kanelrc.cjs

# Generate Démarche Numérique schema types (downloads the latest schema version)
generate-types-ds:
    {{ tsx }} scripts/genere-types-schema-DS.ts --idSchemaDS derogation-especes-protegees

# Generate DS types from the schema file already in the repo (no download)
generate-types-ds-local:
    {{ tsx }} scripts/genere-types-schema-DS.ts --skipDownload --idSchemaDS derogation-especes-protegees

# Génère la table espece_taxref depuis TAXREF (data/sources_especes/TAXREFv18.txt). À lancer en dev comme en prod après mise à jour de la source.
generate-taxref:
    {{ worker }} import-taxref.ts

# Génère la table espece_bdc_statut depuis BDC-Statuts (data/sources_especes/bdc_18_01.csv, tous statuts). À lancer en dev comme en prod après mise à jour de la source.
generate-bdc:
    {{ worker }} import-bdc.ts

# Régénère la table espece_protegee_reference depuis espece_taxref + espece_bdc_statut (à lancer après les sources). La couche manuelle (espece_protegee_modification) n'est pas touchée.
generate-especes-protegees:
    {{ worker }} refresh-reference-especes.ts

# Génère les deux tables sources (TAXREF + BDC) puis la référence (raccourci dev/prod).
generate-especes-sources: generate-taxref generate-bdc generate-especes-protegees

# [ONE-OFF prod] Génère espece_protegee_modification depuis les .ods (drapeaux ministérielle/CNPN + ajouts « Protection Pitchou »), en matchant la référence déjà construite. À lancer une fois au déploiement ; ce script et les .ods seront ensuite supprimés.
generate-modifications-especes:
    {{ worker }} import-modifications-especes.ts

# Sync dossiers from Démarches Simplifiées (no arg: last hours; else since the given date, e.g. just sync-ds 2025-06-01)
sync-ds lastModified="":
    {{ worker }} sync-demarche-numerique.ts --IdSchemaDS derogation-especes-protegees {{ if lastModified == "" { "" } else { "--lastModified " + lastModified } }}

# Run all tests (unit + component + notifications + integration + e2e)
test: test-unit test-onagre test-component test-email-notifications test-integration test-e2e

# Run Svelte component tests (vitest browser mode)
test-component:
    {{ all }} vitest run --config tests/vitest.config.ts --project=component

# Run end-to-end tests with playwright (optional flags passed to playwright, e.g. just test-e2e --grep "mon test" --headed)
test-e2e *flags: (_test-build "http://127.0.0.1:32647" "http://127.0.0.1:32648")
    {{ instructeur }} playwright test --config tests/playwright.config.ts {{ flags }}

# Run integration tests (endpoints + real DB)
test-integration: (_test-build "http://127.0.0.1:32650" "http://127.0.0.1:32649")
    {{ instructeur }} vitest run --config tests/vitest.config.ts --project=integration

# Keep deployment credentials from the shell and Just's dotenv loader out of both builds.
_test-build admin_origin instructeur_origin:
    env -i HOME="$HOME" PATH="$PATH" \
      ${COREPACK_HOME:+"COREPACK_HOME=$COREPACK_HOME"} \
      ${COREPACK_ENABLE_NETWORK:+"COREPACK_ENABLE_NETWORK=$COREPACK_ENABLE_NETWORK"} \
      ORIGIN_ADMIN={{ quote(admin_origin) }} ORIGIN_INSTRUCTEUR={{ quote(instructeur_origin) }} \
      PUBLIC_SITE_URL_ADMIN={{ quote(admin_origin) }} PUBLIC_SITE_URL_PITCHOU={{ quote(instructeur_origin) }} \
      {{ all }} vite build --mode backend-test

# Run unit tests with vitest (every app)
test-unit:
    {{ all }} vitest run --config tests/vitest.config.ts --project=unit

# Run the Onagre import script tests (node:test); those needing the local database skip themselves
test-onagre:
    {{ tsx }} --test 'scripts/onagre/**/*.test.mjs'

# Run unit tests in watch mode
test-unit-watch:
    {{ instructeur }} vitest --config tests/vitest.config.ts --project=unit

# Test email queues against PostgreSQL with simulated delivery, without S3 or real emails
test-email-notifications:
    {{ instructeur }} vitest run --config tests/vitest.config.ts --project=notification-integration
