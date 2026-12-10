# Importing Onagre into production

Importing into production requires the owner's instruction, a reviewed bundle and an agreed
window. This runbook follows the staging procedure of [STAGING.md](STAGING.md); read it first.

## What protects production

Production is recognised by the environment of the Scalingo app and by the operator, never by a
hostname written in the code. Only `production-import.mjs` imports into production, and it stops
before reading the bundle unless every condition holds:

- `APP` is `pitchou` (set by Scalingo) and `PITCHOU_APP` is `instructeur`;
- `PUBLIC_PITCHOU_ENV`, `STAGING_RESET_DATA` and `STAGING_EMAIL_ALLOWLIST` are absent;
- `DATABASE_URL` is set, and the required `--confirm-database=<name>` argument repeats its
  database name (the `DATABASE_URL` path without `/`);
- `S3_BUCKET` is set and is not `pitchou-staging`.

The importer initializes a production import only on the connection this guard opened, and
`staging-import.mjs` keeps its pinned staging target. A bundle names its target in its header:
`write-bundle.mjs production` writes a production bundle, which staging refuses, and production
refuses a staging bundle. A production import grants no reviewer access: group routing alone
assigns the imported dossiers.

The import creates no notification and queues no email: each imported dossier's arrival marker
is removed in its transaction, and routing recalculates assignments silently.
`local-import/verify-projects.mjs` and `bundle-import/verify-run.mjs --disposable --production`
check that `notification_arrival` and `email_notification_outbox` stay empty.

## Before the deployment

The migrations of this release drop two constraints by name. Check that production has them
under exactly these names, `évènement_phase_dossier_dossier_phase_horodatage_unique` and
`porteur_de_projet_check`; a different name makes the instructeur fail to start:

```sql
SELECT conname FROM pg_constraint WHERE conrelid = 'evenement_phase_dossier'::regclass;
SELECT conname FROM pg_constraint WHERE conrelid = 'porteur_de_projet'::regclass;
```

The phase constraint uses `UNIQUE NULLS NOT DISTINCT`, which requires PostgreSQL 15 or later.

Check that each instructor group of the Onagre service correspondence (`groupNameByService` in
`local-import/serviceGroups.mjs`) is active and unique. The query returns no row when they all
are; a missing group otherwise fails every project that needs it:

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

## Deployment order

Deploy the instructeur app `pitchou` first: it runs the migrations when it starts. Deploy the
admin app `pitchou-admin-new` once the instructeur has started.

## Before the import

1. Choose an off-peak window and tell the team.
2. Take a Scalingo backup of the database and wait for it to complete:
   `scalingo --region osc-secnum-fr1 --app pitchou --addon <postgresql addon id> backups-create`.
3. Pause the scheduled tasks on both apps, which share `cron.json`:
   `scalingo --region osc-secnum-fr1 --app pitchou env-set DISABLE_SCHEDULED_TASKS=true`, then
   the same with `--app pitchou-admin-new`. Setting a variable restarts the app.
4. Write the bundle locally from the reviewed project files, in ignored storage, and record the
   SHA256 of each part:

```sh
node --import tsx scripts/onagre/write-bundle.mjs production backups/onagre/migration/full/projects backups/onagre/production-bundle-YYYYMMDD/bundle.json.gz reviewed-cutoff-name 2
```

5. Read the database name from the `DATABASE_URL` of `scalingo --app pitchou env`, without
   copying the password anywhere.

## Commands

Run each command from the operator machine, in a foreground one-off container. Quote the whole
command. Start with a limited dry run, then a complete dry run of each part, then apply the parts
in order:

```sh
scalingo --region osc-secnum-fr1 --app pitchou run --file bundle-part-1-of-2.json.gz "pnpm --filter @pitchou/database exec node --import tsx /app/scripts/onagre/production-import.mjs --confirm-database=DATABASE_NAME /tmp/uploads/bundle-part-1-of-2.json.gz SHA256 20"
scalingo --region osc-secnum-fr1 --app pitchou run --file bundle-part-1-of-2.json.gz "pnpm --filter @pitchou/database exec node --import tsx /app/scripts/onagre/production-import.mjs --confirm-database=DATABASE_NAME /tmp/uploads/bundle-part-1-of-2.json.gz SHA256"
scalingo --region osc-secnum-fr1 --app pitchou run --file bundle-part-1-of-2.json.gz "pnpm --filter @pitchou/database exec node --import tsx /app/scripts/onagre/production-import.mjs --confirm-database=DATABASE_NAME --apply /tmp/uploads/bundle-part-1-of-2.json.gz SHA256"
```

Repeat them for each following part, with its own file and SHA256. The Scalingo CLI refuses
`--detached` together with `--file` (« It is currently impossible to use detached one-off with
an uploaded file »), so the import runs attached and logs one line after each batch. Keep the
terminal open: the CLI may close an attached one-off that exchanges no data for a long time. A
container stopped mid-run rolls back its current batch only.

Each batch of 20 projects commits on its own. To resume after an interruption, a lost
connection or a fix, rerun the same apply command with the same bundle and SHA256: the projects
recorded in `onagre_import.import_progress` for this bundle are skipped and counted as
`resumed`. The logs of the run, and `scalingo --app pitchou logs`, show the last batch summary.

## Reports

Each run writes its own report to the private production bucket, under
`onagre-import/<bundle-sha256>/<mode>-<startedAt>.json`; [STAGING.md](STAGING.md#reports) lists
its fields. Download them with the bucket credentials of the app. Read in each report:

- the duplicate candidates: `failures[].reconciliation[].candidates`, which give the Pitchou
  `dossierId`, `reference`, `name` and match `reasons` of each look-alike dossier;
- the preserved fields: `demandeDetails[].preserved`, as `<sourceKey>.<field>`;
- the records deleted in Pitchou: `demandeDetails[].deleted`;
- the unmapped services: `demandeDetails[].serviceGroup` with `status: "without_group"` and
  `reason: "unmapped_service"`;
- the Onagre pieces without an original file: `enrichment[].unavailableAttachments`.

[LOCAL-IMPORT.md](LOCAL-IMPORT.md#reading-the-import-report) details each of them.

## After the import

Check the counts against the reports, then the invariants; each of the last four queries must
return 0:

```sql
SELECT table_name, count(*) FROM onagre_import.identity
WHERE table_name IN ('dossier_projet', 'dossier', 'dossier_demande') GROUP BY table_name;

SELECT count(*) FROM onagre_import.identity i LEFT JOIN dossier d ON d.id::text = i.target_id
WHERE i.table_name = 'dossier' AND (d.id IS NULL OR d.source <> 'onagre');

SELECT count(*) FROM onagre_import.identity i
WHERE i.table_name = 'dossier'
  AND NOT EXISTS (SELECT 1 FROM dossier_demande m WHERE m.dossier::text = i.target_id);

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

Then open a few imported projects in both apps, and set `DISABLE_SCHEDULED_TASKS=false` again on
`pitchou` and `pitchou-admin-new`.

## Corrections after the import

Correct the reviewed project files, write a new production bundle and import it with a dry run,
then apply. Its new SHA256 imports every project again: the importer updates the fields the
source changed and Pitchou did not, keeps the fields edited in Pitchou (reported as preserved),
keeps the records deleted in Pitchou deleted, and stops on a conflict.
[LOCAL-IMPORT.md](LOCAL-IMPORT.md#listing-what-changed-in-pitchou-since-the-import) gives the
SQL listing the fields changed in Pitchou since the import, and
[the conflict procedure](LOCAL-IMPORT.md#resolving-a-conflict) the reviewed SQL that decides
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
[LOCAL-IMPORT.md](LOCAL-IMPORT.md#linking-onagre-files-later) details the mechanism.

## Archiving

Keep, in the team's private storage: every applied bundle part with its SHA256, the reports of
every run (dry runs included), the reconciliation outputs of `reconcile.mjs`, and the reviewed
project files the bundles were written from. A later correction replays them.

Never drop the `onagre_import` schema, and never edit it by hand outside the conflict
procedure: replaying corrections, linking Onagre files later and knowing what the import wrote
all depend on it.
