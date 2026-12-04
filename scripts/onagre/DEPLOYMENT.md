# Onagre deployments

Use the existing admin application with separate databases:

| App                   | Region         | Role      |
| --------------------- | -------------- | --------- |
| pitchou-admin-staging | osc-fr1        | workspace |
| pitchou-admin         | osc-secnum-fr1 | rehearsal |

The similarly named `osc-secnum-fr1/pitchou-admin-staging` is the existing staging app. Do not repoint it.

Both new deployments require `PITCHOU_APP=admin`, `PUBLIC_PITCHOU_ENV=staging`,
`ONAGRE_DEPLOYMENT_ROLE=workspace` or `rehearsal`, and their own `DATABASE_URL`.
`scripts/start.sh` applies migrations and starts admin without wiping or seeding data.
`scripts/scheduled-task.sh` suppresses the shared scheduler jobs in either Onagre role.
An invalid role fails startup. Regular instructeur staging preserves data by default;
its destructive reset now requires `STAGING_RESET_DATA=true`.

Set `ONAGRE_SOURCE_INSTANCE=onagre-national` consistently across dumps and environments.

Set `ORIGIN` and `PUBLIC_SITE_URL_ADMIN` to that app's HTTPS URL, and register its
`/auth/callback` URL with the configured ProConnect client. Use a fresh
`ADMIN_SESSION_SECRET`. Unset `SESSION_COOKIE_DOMAIN` for host-only cookies.
Use `BODY_SIZE_LIMIT=66M` for prepared dump uploads. Keep production Brevo,
Démarche Numérique and object-storage credentials out of both deployments.
An absent `STAGING_EMAIL_ALLOWLIST` blocks email delivery. Attachment operations
need a separately provisioned test bucket; database restores do not copy file bytes.

## First setup

1. Back up the existing local Onagre workspace before transferring it.
2. Restore that backup into a new, empty workspace database. Never reuse the
   legacy app's old `DATABASE_URL` without checking its destination.
3. Restore a recent production backup into the separate rehearsal database.
   Apply migrations, then transfer preparation data using `transfer.ts`.
4. Configure the intended team with `bootstrap-team.ts`. It requires
   `ONAGRE_EXPECTED_DATABASE` to equal the isolated database name and
   `PITCHOU_ADMIN_EMAILS` to contain the allowed team emails. Default is preview;
   append `--apply` to activate those accounts, disable other accounts and revoke
   copied sessions. It preserves historical identities and permissions in history.
5. Verify snapshot, correspondence, revision and source row counts before directing
   the team to the workspace. Verify an authenticated route and ProConnect redirect.
6. Enable database backups. A decision JSON export is not a full database backup.

The shared workspace owns the team's decisions. A rehearsal uses a fixed copy.
Reset only the rehearsal database, by an explicit operator operation. Never restore
the rehearsal database over production. A later production import must reconcile
against the production dossiers that exist at that time.

## Removed preparation features

The admin import, Services et groupes, Objets et activités, Règles communes,
document library and Questions features were removed, with their seven
migrations. Knex refuses to start on a database that already applied them
(`The migration directory is corrupt`). Before deploying this version over such a
database (shared workspace, rehearsal, local workspace), back it up, export
anything the team wants to keep, then run in one transaction:

```sql
DROP TABLE IF EXISTS onagre_import_batch, onagre_import_job, onagre_import_identity,
  onagre_import_run, onagre_service_mapping_revision, onagre_service_mapping,
  onagre_group_catalog, onagre_question_revision, onagre_question,
  onagre_shared_rule_revision, onagre_shared_rule, onagre_document_row,
  onagre_document_sheet, onagre_document;
ALTER TABLE onagre_mapping DROP COLUMN IF EXISTS activity_code;
DELETE FROM knex_migrations WHERE name IN (
  '20261027120000_onagre-shared-rules.ts', '20261028120000_onagre-documents.ts',
  '20261029120000_onagre-import-runs.ts', '20261031120000_onagre-import-jobs.ts',
  '20261101120000_onagre-service-mappings.ts', '20261102120000_onagre-activity-choice.ts',
  '20261104120000_onagre-questions.ts');
```

A database restored from production never applied them and needs nothing.

## Delivery

Deploy a reviewed, tested Git commit archive to these two apps. Their separate
builds use their respective origins. Do not push the experiment to the existing
production or staging deployment branches. After deployment, check HTTPS readiness
and database access before sharing the URL. A successful build alone is insufficient.

An owner-authorised demonstration of reviewed migration progress on regular staging
uses the separate [staging import runbook](STAGING.md), without repointing either
Onagre workspace/rehearsal app.
