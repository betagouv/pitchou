# Importing Onagre into staging or production

Deploying and importing require the owner's instruction, a reviewed bundle and an agreed window.
Staging and production follow the same procedure; only the apps, the entry point and what a
restart does differ.

## Staging and production

|                                | Staging                                                                              | Production                                     |
| ------------------------------ | ------------------------------------------------------------------------------------ | ---------------------------------------------- |
| Instructeur app                | `pitchou-staging`                                                                    | `pitchou`                                      |
| Admin app                      | `pitchou-admin-staging`                                                              | `pitchou-admin-new`                            |
| Deployed branch                | `staging`                                                                            | `main`                                         |
| Entry point                    | `staging-import.mjs`                                                                 | `production-import.mjs --confirm-database=…`   |
| Bundle                         | `write-bundle.mjs staging`                                                           | `write-bundle.mjs production`                  |
| Reviewer access                | optional, see [Commands](#commands)                                                  | none: group routing alone assigns the dossiers |
| A start of the instructeur app | wipes the database, `onagre_import` and the S3 files, reports included, then reseeds | resets nothing                                 |

On staging, every start of `pitchou-staging` (deployment, restart, scaling, or an automatic
restart after a crash, or a change of its environment variables with `env-set`) wipes its database, the `onagre_import` registry and progress, and its S3
files, including the import reports, then reseeds. Do not deploy, restart or scale
`pitchou-staging` between the first apply and the end of its review, tell the team, and download
the reports as soon as the run ends; after a restart, run the import again from the start.
Starting the admin staging app resets nothing. Both apps of an environment share the instructeur
database.

The commands of this runbook read the target from shell variables. Set them in the operator's
terminal:

```sh
# Staging
APP=pitchou-staging ADMIN_APP=pitchou-admin-staging BRANCH=staging TARGET=staging IMPORT=staging-import.mjs
# Production (IMPORT is set in Before the import, once the database name is read)
APP=pitchou ADMIN_APP=pitchou-admin-new BRANCH=main TARGET=production IMPORT=
```

Staging and production are run days apart: in a new terminal, and before each section, check the
target with `echo "$APP $ADMIN_APP $BRANCH $TARGET $IMPORT"`.

For the import, a mismatch stops before any write: each entry point refuses the other
environment's app, and each environment refuses a bundle written for the other. Nothing checks
the other Scalingo commands (`env-set`, `restart`, `scale`, `one-off-stop`): they act on the app
the variables name.

## What protects each target

Only `staging-import.mjs` imports into staging. It checks that `PUBLIC_PITCHOU_ENV` is `staging`,
`PITCHOU_APP` is `instructeur`, `STAGING_EMAIL_ALLOWLIST` is set, and that the database, the
bucket and the S3 endpoint are the pinned staging ones.

Production is recognised by the environment of the Scalingo app and by the operator, never by a
hostname written in the code. Only `production-import.mjs` imports into production, and it stops
before reading the bundle unless every condition holds:

- `APP` is `pitchou` (set by Scalingo) and `PITCHOU_APP` is `instructeur`;
- `PUBLIC_PITCHOU_ENV` and `STAGING_EMAIL_ALLOWLIST` are absent;
- `DATABASE_URL` is set, and the required `--confirm-database=<name>` argument repeats its
  database name (the `DATABASE_URL` path without `/`; [Before the import](#before-the-import)
  reads it);
- `S3_BUCKET` is set and is not `pitchou-staging`.

The importer initializes a production import only on the connection this guard opened. A
production import grants no reviewer access.

The import creates no notification and queues no email: each imported dossier's arrival marker
is removed in its transaction, and routing recalculates assignments silently.
`local-import/verify-projects.mjs` and `bundle-import/verify-run.mjs --disposable --production`
check that `notification_arrival` and `email_notification_outbox` stay empty.

## The bundle

`write-bundle.mjs` writes a private gzip NDJSON bundle from the reviewed project files, both in
ignored storage. Its header names the target and the reviewed cutoff and holds the project count;
each following line holds one checksummed prepared project. The command writes every
`<projet>.json` in numeric order, escapes U+2028, U+2029 and U+0085 (`\u2028`, `\u2029`,
`\u0085`: the reader splits lines on them, and some prepared projects contain them), validates
each project (naming the file that fails, without leaving a partial bundle) and refuses to
replace an existing bundle. The import validates the entire stream before opening a database
connection.

Scalingo refuses `run --file` uploads over 100 MB, so pass a number of parts: each
`bundle-part-N-of-M.json.gz` holds a contiguous range of projects, stays under 95 MB (the
command fails otherwise; use more parts) and prints its own SHA256. The bundle gives every
occurrence of a SIRET the company metadata of its first occurrence in project order, in every
part, so the import order does not change company metadata.

The bundle carries no species reference rows: an impact whose species is not in the target's
`espece_protegee` list fails its project with `Species or impact reference no longer matches the
proposal`, and the dry run reports it. Research that has not passed semantic review must remain
outside the bundle. Keep source data, credentials, bundles and reports in ignored private
storage, never Git.

## Before the deployment

On staging, back up the database, record the previous staging commit and verify the staging
email allowlist. Build the `staging` branch from `main`, merge the reviewed feature commit
locally, then push once with an exact `--force-with-lease` when resetting the branch was
authorised. This avoids deploying intermediate `main`.

In production, the migrations of this release drop two constraints by name. Check that
production has them under exactly these names, `évènement_phase_dossier_dossier_phase_horodatage_unique`
and `porteur_de_projet_check`; a different name makes the instructeur fail to start. Staging
recreates its schema at every start and needs no check:

```sql
SELECT conname FROM pg_constraint WHERE conrelid = 'evenement_phase_dossier'::regclass;
SELECT conname FROM pg_constraint WHERE conrelid = 'porteur_de_projet'::regclass;
```

The phase constraint uses `UNIQUE NULLS NOT DISTINCT`, which requires PostgreSQL 15 or later.

On both, check that each instructor group of the Onagre service correspondence
(`groupNameByService` in `local-import/serviceGroups.mjs`) is active and unique. The query returns
no row when they all are; a missing group otherwise fails every project that needs it:

```sql
SELECT expected.name, count(g.id) FILTER (WHERE g.active) AS active_groups
FROM (VALUES ('DEAL Guadeloupe'), ('DGTM Guyane'), ('DEAL Martinique'), ('DEALM Mayotte'),
  ('DEAL Réunion'), ('DTAM 975'), ('DREAL Grand Est'), ('DREAL Nouvelle-Aquitaine'),
  ('DREAL Auvergne-Rhône-Alpes'), ('DREAL Centre Val de Loire'), ('DREAL de Corse et DMLC'),
  ('DREAL BFC'), ('DREAL Occitanie'), ('DREAL Hauts-de-France'), ('DREAL PACA'),
  ('DREAL Pays de la loire'), ('DRIEAT IDF'), ('DDTM 22 - Côtes-d''Armor'),
  ('DDTM 35 - Ille-et-Vilaine'), ('DDTM 56 - Morbihan'), ('DDTM 59 - Nord'), ('DDT 60 - Oise'),
  ('DDTM 62 - Pas-de-Calais'), ('TAAF'), ('DREAL Normandie')) AS expected(name)
LEFT JOIN groupe_instructeurs g ON g.name = expected.name
GROUP BY expected.name
HAVING count(g.id) FILTER (WHERE g.active) <> 1;
```

On staging, run this check after the deployment: the start replaces the data with the seed.

## Deployment order

Both apps of an environment deploy their branch automatically
([documentation/ci.md](../../documentation/ci.md)). The instructeur app runs the migrations when
it starts; until then the admin app, on the new code, reads a schema that is not migrated yet.
Deploy the admin app once the instructeur has started:

1. Before merging or pushing, turn off the admin app's automatic deployment:
   `scalingo --region osc-secnum-fr1 --app "$ADMIN_APP" integration-link-update --no-auto-deploy`.
2. Merge into `main`, or push `staging`. The instructeur app deploys and migrates; wait until its
   deployment succeeds (`scalingo --region osc-secnum-fr1 --app "$APP" deployments`) and the app
   answers.
3. Deploy the admin app, then turn its automatic deployment back on:
   `scalingo --region osc-secnum-fr1 --app "$ADMIN_APP" integration-link-manual-deploy "$BRANCH" --follow`,
   then `scalingo --region osc-secnum-fr1 --app "$ADMIN_APP" integration-link-update --auto-deploy --branch "$BRANCH"`.

Without the first step, both apps deploy together and the admin app may return errors for a
few minutes, until the instructeur has migrated.

## Before the import

1. In production, choose an off-peak window long enough for the complete dry run and the apply
   of each part, as long as they took on staging (see [Reports](#reports)), and tell the team.
2. Write the bundle locally (see [The bundle](#the-bundle)) and record the SHA256 of each part:

   ```sh
   node --import tsx scripts/onagre/write-bundle.mjs "$TARGET" backups/onagre/migration/full/projects "backups/onagre/$TARGET-bundle-YYYYMMDD/bundle.json.gz" reviewed-cutoff-name 2
   ```

3. In production, read the database name, which `--confirm-database` repeats, then set `IMPORT`.
   The command prints only the name, never the password:

   ```sh
   scalingo --region osc-secnum-fr1 --app pitchou env-get DATABASE_URL | sed -nE 's#^[a-z]+://[^/]*/([^/?]+).*$#\1#p; s#^(\$[A-Z_]+)$#\1#p'
   IMPORT="production-import.mjs --confirm-database=DATABASE_NAME"
   ```

   If it prints a variable name such as `$SCALINGO_POSTGRESQL_URL`, `DATABASE_URL` refers to that
   variable: run the same command with that name in place of `DATABASE_URL`. If it prints
   nothing, the value is not a URL: stop and check the app's configuration.

4. Note the UTC time (`date -u +%Y-%m-%dT%H:%M:%SZ`), then pause the Démarche Numérique sync and
   the notification emails. Only `PITCHOU_APP=instructeur` runs scheduled workers. Keep
   `PAUSE_DN_SYNC_AND_EMAILS=true` on admin in case of a rollback to an older version.
   Check it: `scalingo --region osc-secnum-fr1 --app "$ADMIN_APP" env-get PAUSE_DN_SYNC_AND_EMAILS`
   must print `true`; if not, set it first:
   `scalingo --region osc-secnum-fr1 --app "$ADMIN_APP" env-set PAUSE_DN_SYNC_AND_EMAILS=true`.
   Then pause the instructeur app:
   `scalingo --region osc-secnum-fr1 --app "$APP" env-set PAUSE_DN_SYNC_AND_EMAILS=true`. The
   value must be exactly `true`; the purge jobs go on. The variable should apply only to jobs that
   start after it is set (not verified): with `scalingo --region osc-secnum-fr1 --app "$APP" ps`,
   check that no scheduled job is still running; if a sync is running, wait for it to end and
   check again. After the next ten-minute run, the logs must show the two jobs starting
   (`started with the command 'test "$PAUSE_DN_SYNC_AND_EMAILS"…`) and stopping at once, with no
   `Synchronisation des dossiers` line and no e-mail result such as `{"sent":0,"failed":0}`:

   ```sh
   scalingo --region osc-secnum-fr1 --app "$APP" logs -n 1000 | grep -E "one-off|Synchronisation des dossiers|\"sent\""
   ```

   The `one-off` lines also show the purge jobs and manual runs. If a `Synchronisation des
   dossiers` line or an e-mail result still appears after the variable was set, restart the app
   (`scalingo --region osc-secnum-fr1 --app "$APP" restart`) and check again. On staging, `env-set`
   and `restart` both restart `pitchou-staging` and wipe its data: pause it before the dry runs,
   then leave its variables alone until the end of the review.

## SQL console

`scalingo --region osc-secnum-fr1 --app "$APP" pgsql-console --env DATABASE_URL` opens `psql` on
the database the import uses. The queries of this runbook only read, except the reviewed
recipes of [IMPORT-REFERENCE.md](IMPORT-REFERENCE.md#resolving-a-conflict).

## Commands

Run each command from the operator machine, in a foreground one-off container. Quote the whole
command, or the Scalingo CLI reads `--import` as its own flag. The deployed image drops the root
development dependencies, so run through `@pitchou/database`, which ships `tsx`, as
`scripts/start.sh` does, with absolute paths. Start with a limited dry run of the first 20
projects, then a complete dry run of each part:

```sh
scalingo --region osc-secnum-fr1 --app "$APP" run --file bundle-part-1-of-2.json.gz "pnpm --filter @pitchou/database exec node --import tsx /app/scripts/onagre/$IMPORT /tmp/uploads/bundle-part-1-of-2.json.gz SHA256 20"
scalingo --region osc-secnum-fr1 --app "$APP" run --file bundle-part-1-of-2.json.gz "pnpm --filter @pitchou/database exec node --import tsx /app/scripts/onagre/$IMPORT /tmp/uploads/bundle-part-1-of-2.json.gz SHA256"
```

On staging, an existing active reviewer email can follow the SHA256, before the limit. Without a
reviewer, existing dossier access is left unchanged and group routing alone assigns imported
dossiers. With one, the reviewer receives an `instruct` grant on each imported dossier; an
existing read-only grant for that account stops the project instead of being upgraded, so pass a
reviewer only when that account has none. Production refuses a reviewer.

Repeat the complete dry run for each following part, with its own file and SHA256, in order. A dry
run rolls back its writes, not the `dossier` id sequence: each complete dry run advances it by
about 21,000, the number of demandes it creates.

Once the dry runs are reviewed, and just before the first apply, take a backup and wait until it
is done. On staging, the backup is optional: a restart returns it to the seed. `addons` gives the id of the PostgreSQL add-on, and `backups` lists the backups with
their status:

```sh
scalingo --region osc-secnum-fr1 --app "$APP" addons
scalingo --region osc-secnum-fr1 --app "$APP" --addon ADDON_ID backups-create
scalingo --region osc-secnum-fr1 --app "$APP" --addon ADDON_ID backups
```

Once the backup is listed as done, note the UTC time (`date -u +%Y-%m-%dT%H:%M:%SZ`) and, in
the [SQL console](#sql-console), the state that [a restore](#rolling-back) must bring back.
The database may already hold dossiers with the source `onagre`, so a restore is checked against
these values, not against 0:

```sql
SELECT (SELECT count(*) FROM dossier WHERE source = 'onagre') AS onagre_dossiers,
       to_regnamespace('onagre_import') AS registry;
```

Before the first apply, `registry` is empty: each dry run rolls back the registry it creates.
Before a later apply, such as [a correction](#corrections-after-the-import), note also:

```sql
SELECT
  (SELECT count(*) FROM onagre_import.identity i LEFT JOIN dossier d ON d.id::text = i.target_id
   WHERE i.table_name = 'dossier' AND d.id IS NULL) AS registered_without_dossier,
  (SELECT count(*) FROM dossier d WHERE d.source = 'onagre' AND NOT EXISTS (
     SELECT 1 FROM onagre_import.identity i
     WHERE i.table_name = 'dossier' AND i.target_id = d.id::text)) AS onagre_outside_registry;
```

If the add-on has point-in-time recovery, the time noted can replace the backup; the backup
remains the simplest point to return to. Then apply the parts in order (part 1, then part 2, …),
each with its own file and SHA256:

```sh
scalingo --region osc-secnum-fr1 --app "$APP" run --file bundle-part-1-of-2.json.gz "pnpm --filter @pitchou/database exec node --import tsx /app/scripts/onagre/$IMPORT --apply /tmp/uploads/bundle-part-1-of-2.json.gz SHA256"
```

The Scalingo CLI refuses `--detached` together with `--file` (« It is currently impossible to
use detached one-off with an uploaded file »), so the import runs attached and logs one line of
counters after each batch, then a final line with the totals, the number of failures and the
report key. Keep the terminal open: the CLI may close an attached one-off that exchanges no data
for a long time. A container stopped mid-run, by `scalingo --region osc-secnum-fr1 --app "$APP" one-off-stop ONE_OFF`
for instance (`ps` lists the one-offs), rolls back its current batch only.

Both modes import batches of 20 projects, each in its own transaction: the dry run rolls it back,
apply commits it. A failed batch is retried project by project, and the failures are collected
without stopping the run. A lost database connection (SQLSTATE class `08`, `57P01`,
`ECONNRESET`…) stops the run with a clear message instead. Existing data is never deleted.

To resume after an interruption, a lost connection or a fix, rerun the same apply command with
the same bundle and SHA256: the projects recorded in `onagre_import.import_progress` for this
bundle are skipped and counted as `resumed`. Progress is recorded in the transaction of each
batch, one row per committed project. Each part resumes on its own. The logs of the run,
and `scalingo --region osc-secnum-fr1 --app "$APP" logs`, show the last batch summary. This query
shows what each bundle committed, the latest first:

```sql
SELECT progress_sha256, count(*), min(completed_at), max(completed_at)
FROM onagre_import.import_progress
GROUP BY progress_sha256
ORDER BY max(completed_at) DESC;
```

`progress_sha256` holds the run's `progressSha256`, not the bundle SHA256: the hash of the bundle
SHA256, the importer version and the attachment manifest, so a new manifest imports every
project again. (Earlier runs named this column `bundle_sha256`; the importer renames it.) The
underlying importer preserves human edits and rejects unowned conflicts. A project recorded as
done whose `projet` disappeared, as after a database reset that kept `onagre_import`, stops the
resume with an explicit error.

### Replaying projects imported with shared access

Migration `20261214110000_per-dossier-access.ts` creates a manual inclusion on each
dossier where local routing would remove or reduce a group's access. No replay is needed to
preserve these assignments. Existing manual exclusions and read-only overrides take
precedence. Verify the counts in [After the import](#after-the-import) against the backup.

Migrated inclusions are managed in Admin. They have no new Onagre import identity.
Any active assignment, including read-only access, prevents service fallback. If an admin
chooses « Suivre les règles automatiques » and no group remains, a future replay can assign
the mapped service with instruction access. Choose « Exclure durablement » to keep a
specific group out even on replay.

The per-demande importer uses a new progress key. The first replay processes all projects
in the bundle, including previously completed ones. Later runs with the same key resume as
usual. Removing a previously imported override still prevents its recreation on that demande.

Onagre attachments are uploaded before their database transaction commits. A failed commit can
leave unreferenced objects; it cannot leave a committed missing attachment.

## While a batch runs

A batch holds the advisory lock `2105102026`, and, when it creates dossiers,
`LOCK TABLE public.dossier IN SHARE ROW EXCLUSIVE MODE`, which makes every other write to a
dossier wait. Instructors' saves, sign-ins and follow changes, every write of the admin app and
the Démarche Numérique sync take the same advisory lock. Both locks are released when the batch
commits or rolls back, dry runs included, and no lock is held between batches. Any of these
actions can therefore wait for the end of a batch.

The « Lancer la synchronisation » button of the admin page « Tech » starts a Démarche Numérique
sync that the pause of the scheduled tasks does not stop: ask the admins not to use it during
the window.

The importer waits at most 3 seconds for a lock (`lock_timeout`) and lets a statement run at
most 20 seconds (`statement_timeout`). A project stopped by either fails with `55P03` or `57014`
(or `40P01` for a deadlock, `40001` for a serialisation failure). These failures need no
reconciliation: the final message counts them apart, and rerunning the same command retries
them.

## Reports

Each run writes its own report to the app's private bucket, under
`onagre-import/<bundle-sha256>/<mode>-<startedAt>.json`, when it starts, every 25 batches, on
error and at the end; a later run never overwrites it. The logs show only counters; names and
messages stay in the report. On staging, download the reports before any start of
`pitchou-staging`, which deletes them, and note the `startedAt` and `finishedAt` of the complete
dry run and of the apply of each part: they size the production window. List the reports, then download one, with the app's own
credentials:

```sh
cd "$(git rev-parse --show-toplevel)"
mkdir -p "backups/onagre/$TARGET-reports"
scalingo --region osc-secnum-fr1 --app "$APP" run --silent "pnpm --filter @pitchou/database exec node --import tsx /app/scripts/onagre/bundle-import/reports.mjs $TARGET list" > "backups/onagre/$TARGET-reports/reports.tsv"
scalingo --region osc-secnum-fr1 --app "$APP" run --silent "pnpm --filter @pitchou/database exec node --import tsx /app/scripts/onagre/bundle-import/reports.mjs $TARGET get onagre-import/SHA256/apply-STARTED_AT.json" > "backups/onagre/$TARGET-reports/apply-STARTED_AT.json"
jq -e . "backups/onagre/$TARGET-reports/apply-STARTED_AT.json" > /dev/null
```

`list` prints one line per report, `<last modified> <size> <key>`, in key order, and accepts a
bundle SHA256 to list only its reports; `get` accepts only a report key. They write under the
root of the repository, whose `backups/` is ignored by git: the reports name projects and people.
`jq` fails if the CLI mixed anything into the JSON. The report holds:

- `mode`, `environment`, `bundleSha256`, `progressSha256`, `reviewedThrough`, `part`,
  `startedAt`, `finishedAt`, and `error` when the run stopped;
- the counters `projects`, `demandes`, `resumed`, `created`, `updated`, `deleted`,
  `preservedEdits` and `batches`;
- `failures`: one entry per project not imported, with its `projectKey`, `message`, `code` and,
  for duplicate candidates, `reconciliation`;
- `demandeDetails`: one entry per demande whose replay updated fields, kept local edits or
  deletions, retained records removed from the source, or left it without its own instructor
  group: `dossierId`, `sourceKey`, `updated` and `preserved` (`<sourceKey>.<field>`), `deleted`,
  `retainedRemovedRecords` and `serviceGroup`;
- `enrichment`: the attachments of each demande without an original file
  (`unavailableAttachments`) or not linked because of a filename `conflicts`.

Read in each report:

- the duplicate candidates: `failures[].reconciliation[].candidates`, which give the Pitchou
  `dossierId`, `reference`, `name` and match `reasons` of each look-alike dossier;
- the fields a correction changed: `demandeDetails[].updated`;
- the preserved fields: `demandeDetails[].preserved`;
- the records deleted in Pitchou: `demandeDetails[].deleted`;
- the unmapped services: `demandeDetails[].serviceGroup` with `status: "without_group"` and
  `reason: "unmapped_service"`;
- the Onagre pieces without an original file: `enrichment[].unavailableAttachments`.

[IMPORT-REFERENCE.md](IMPORT-REFERENCE.md#reading-the-import-report) details each of them. A project
with duplicate candidates is not imported; it stays in the reports, the archived bundles and the
outputs of `reconcile.mjs`. Importing it after review, or completing the matching Démarche
Numérique dossier, is a development for after the production import
([IMPORT-REFERENCE.md](IMPORT-REFERENCE.md#reconcile-existing-records-before-importing)).

## After the import

Check the final failure list and the counts against the reports, then the invariants; each of the
last four queries must return 0:

```sql
SELECT table_name, count(*) FROM onagre_import.identity
WHERE table_name IN ('projet', 'dossier', 'edge_dossier__projet') GROUP BY table_name;

SELECT count(*) FROM onagre_import.identity i JOIN dossier d ON d.id::text = i.target_id
WHERE i.table_name = 'dossier' AND d.source <> 'onagre';

SELECT count(*) FROM onagre_import.identity i JOIN dossier d ON d.id::text = i.target_id
WHERE i.table_name = 'dossier'
  AND NOT EXISTS (SELECT 1 FROM edge_dossier__projet m WHERE m.dossier = d.id);

SELECT count(*) FROM notification_arrival n
JOIN onagre_import.identity i ON i.table_name = 'dossier' AND i.target_id = n.dossier::text;

SELECT count(*) FROM email_notification_outbox o
JOIN onagre_import.identity i ON i.table_name = 'dossier' AND i.target_id = o.dossier::text;
```

List the imported demandes without an instructor group, and compare them with the
`serviceGroup` entries of the reports:

```sql
SELECT i.dossier_key, d.id, d.name FROM onagre_import.identity i
JOIN dossier d ON d.id::text = i.target_id
WHERE i.table_name = 'dossier'
  AND NOT EXISTS (SELECT 1 FROM edge_groupe_instructeurs__dossier e WHERE e.dossier = d.id);
```

Then open a few imported projects in both apps, with their project membership and attachments;
on staging, check also the reviewer's access before sharing the demonstration. Resume the
scheduled tasks:

1. Set `PAUSE_DN_SYNC_AND_EMAILS=false` on the instructeur app only, with `env-set`: the admin
   app keeps `true`, so that it never runs these jobs. After the next ten-minute run, the
   instructeur logs must show `Synchronisation des dossiers` and the e-mail result again; restart
   the app if they do not. On staging, this `env-set` restarts `pitchou-staging` and wipes the
   import: resume only once the review is over and the reports are downloaded.
2. Catch up the Démarche Numérique sync. A scheduled sync reads only the dossiers modified in
   the last 12 hours, so the changes made during a longer pause would never be read. Run one sync
   from the time noted before pausing, minus an hour:

   ```sh
   scalingo --region osc-secnum-fr1 --app "$APP" run --size L "pnpm --filter @pitchou/worker exec tsx sync-demarche-numerique.ts --IdSchemaDS derogation-especes-protegees --lastModified=2026-01-01T07:00:00Z"
   ```

   Its first line must name that date (« modifiés depuis le … »): an invalid date falls back to
   the last 12 hours without error. The command does not go through the pause switch, and runs
   next to the scheduled sync of the instructeur app. A pause shorter than 12 hours would make the
   catch-up unnecessary, but it costs one command and covers an overrun or a rollback: run it
   every time.

## Rolling back

The import never deletes anything, and a replay cannot remove what an earlier apply created:
leaving a project out of a new bundle leaves its dossiers in place. The group overrides it
created stay on their respective dossiers.

- **Remove a wrong group** in the « Affectations aux groupes instructeurs » section of the
  dossier in the admin app: a replay never recreates an override an admin removed.
- **Replay an amended bundle** when imported data is wrong but should exist: a field, a record,
  a porteur, a missing project. See [Corrections after the import](#corrections-after-the-import).
- **Restore the database** when the apply created what must not exist: dossiers that should not
  have been imported, wrong group overrides, or changes outside the imported dossiers. On
  staging, restarting `pitchou-staging` returns to the seed instead, and the steps below are not
  needed.

Stop applying, by interrupting the command or with `one-off-stop`, and decide with the owner when
an apply's counters or failures differ from the complete dry run of the same part, when an
invariant of [After the import](#after-the-import) is not 0, when imported projects open with
errors in either app, or when instructors report errors or long waits. Committed batches stay;
stopping costs nothing.

Restoring returns the whole database, `public` and `onagre_import` together, to the backup or
the point in time. Everything written since is lost: the import, and the instructors' work since
the backup; tell the team before, and say what they must redo. Emails sent since are not undone,
and may be sent again: a restore after the scheduled tasks resumed brings their outbox rows
back as pending, and the catch-up sends the arrival emails of the dossiers it creates again.
The CLI used to write this runbook (1.35.1) has no restore command: restore from the database
dashboard of the add-on. This step has not been tried. In order:

1. Pause the Démarche Numérique sync and the e-mails on the instructeur app if they run, as in
   [Before the import](#before-the-import). Stop the web containers of both apps, so that
   nobody writes during the restore: note the count `scalingo --region osc-secnum-fr1 --app "$APP" ps`
   gives, then `scalingo --region osc-secnum-fr1 --app "$APP" scale web:0`, and the same with
   `--app "$ADMIN_APP"`.
2. Note the last value of the dossier id sequence. If it gives no number, stop and check the
   rights of the database user before restoring:

   ```sql
   SELECT pg_sequence_last_value(pg_get_serial_sequence('dossier', 'id')::regclass);
   ```

3. Restore the backup, or the time noted after it.
4. Move the dossier id sequence past every id used before the restore, so that no new dossier,
   from the catch-up for instance, reuses the id of a removed dossier that a report or a shared
   link names. The sequence never moves back:

   ```sql
   SELECT setval(pg_get_serial_sequence('dossier', 'id'), GREATEST(
     NOTED_VALUE,
     pg_sequence_last_value(pg_get_serial_sequence('dossier', 'id')::regclass),
     (SELECT max(id) FROM dossier)));
   ```

5. Check the values noted after the backup, before anyone writes again. The first query must
   give the same `onagre_dossiers` and `registry`. If `registry` was empty, it is empty again
   and the check is done. Otherwise, the second query of [Commands](#commands) must give the
   same values, and this one a time earlier than the restore point:

   ```sql
   SELECT max(completed_at) FROM onagre_import.import_progress;
   ```

6. Scale the web containers of the instructeur app, then of the admin app, back to the counts
   noted.
7. Resume the scheduled tasks on the instructeur app only, then run the Démarche Numérique
   catch-up of [After the import](#after-the-import), from the time noted before the pause during
   which the restored backup was taken, minus an hour: the restored database holds the Démarche
   Numérique changes up to that pause only. A pause noted at step 1 comes later, and is not the
   start.

## Corrections after the import

Correct the reviewed project files, write a new bundle and import it in the same window as the
first import: [note the time and pause the scheduled tasks](#before-the-import), ask the admins
not to start a sync, run the dry runs, take a backup and note the time and both queries of
[Commands](#commands), apply, check [After the import](#after-the-import), then resume the
scheduled tasks and run the catch-up. On staging, the tasks are still paused during the review:
apply the correction without changing the environment of `pitchou-staging`. Its new SHA256 imports every project again: the importer
updates the fields the source changed and Pitchou did not, keeps the fields edited in Pitchou
(reported as preserved), keeps the records deleted in Pitchou deleted, and stops on a conflict.
[IMPORT-REFERENCE.md](IMPORT-REFERENCE.md#listing-what-changed-in-pitchou-since-the-import) gives the
SQL listing the fields changed in Pitchou since the import, and
[the conflict procedure](IMPORT-REFERENCE.md#resolving-a-conflict) the reviewed SQL that decides
which value wins.

## Linking Onagre files later

The original Onagre files are not available yet, and the import never presents a piece without
its file as available. What keeps a later link possible is kept on purpose:

- `onagre_import.identity` maps each `onagre-national:demandes:<id>` key to its `dossier.id`;
- the archived bundles hold each piece's `piecesjointesid` and `nompj` in the demande's
  `source.rows.piecesjointes`;
- the reports list the pieces without a file in `enrichment[].unavailableAttachments`;
- replaying a bundle with a manifest (`ONAGRE_ATTACHMENT_MANIFEST`) creates one `file` and one
  `other_attachment` per piece, without duplicates on later replays.

The manifest and its files must currently be inside the ignored workspace of a Git checkout. The
Scalingo container is not one, and `scalingo run --file` accepts at most 100 MiB per file, so
linking files in production waits for a post-production task that loads them from a bucket.
[IMPORT-REFERENCE.md](IMPORT-REFERENCE.md#linking-onagre-files-later) details the mechanism.

## Archiving

Keep, in the team's private storage: every applied bundle part with its SHA256, the reports of
every run (dry runs included), the reconciliation outputs of `reconcile.mjs`, and the reviewed
project files the bundles were written from. A later correction replays them.

Never drop the `onagre_import` schema, and never edit it by hand outside the reviewed recipes
of [the conflict procedure](IMPORT-REFERENCE.md#resolving-a-conflict): replaying corrections, linking
Onagre files later and knowing what the import wrote all depend on it.
