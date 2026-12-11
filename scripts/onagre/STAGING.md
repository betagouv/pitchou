# Demonstrating reviewed Onagre progress on regular staging

Deploying to regular staging and importing data requires the owner's instruction.

Every start of the instructeur staging app (deployment, restart, scaling, or an automatic
restart after a crash) wipes its database, the `onagre_import` registry and progress, and its
S3 files, including the import reports, then reseeds. Do not deploy, restart or scale
`pitchou-staging` between the import and the end of its review, tell the team, and download
the reports as soon as the run ends; after a restart, run the import again from the start.
Starting the admin staging app resets nothing. Both regular apps share the instructeur database.

Before deployment, back up the database, record the previous staging commit,
and verify the staging email allowlist. Build staging from `main`, merge the
reviewed feature commit locally, then push once with an exact force-with-lease
when resetting the branch was authorised. This avoids deploying intermediate main.

`staging-import.mjs` accepts a private gzip NDJSON bundle, its SHA256, and optionally an
existing active reviewer email. Without a reviewer, existing dossier access is left unchanged
and group routing alone assigns imported dossiers. With one, the reviewer receives an
`instruct` grant on each imported dossier; an existing read-only grant for that account stops
the project instead of being upgraded, so pass a reviewer only when that account has none. The bundle identifies the reviewed cutoff and contains
checksummed prepared projects plus species reference rows. A header contains the
reference rows and project count; subsequent lines contain one project each. Escape U+2028,
U+2029 and U+0085 in each line (`\u2028`, `\u2029`, `\u0085`): the reader splits lines on
them, and some prepared projects contain them. The
entire stream is validated before opening a database connection. Keep source data,
credentials, bundles and reports in ignored private storage, never Git.

Build the bundle locally from the prepared project files, both in ignored storage. The command
writes every `<projet>.json` in numeric order, escapes U+2028, U+2029 and U+0085, validates each
project (naming the file that fails, without leaving a partial bundle) and refuses to replace an
existing bundle. Scalingo refuses `run --file` uploads over 100 MB, so pass a number of parts:
each `bundle-part-N-of-M.json.gz` holds a contiguous range of projects, stays under 95 MB (the
command fails otherwise; use more parts) and prints its own SHA256. Import the parts one after
the other, in order (part 1, then part 2, …), each with its own SHA256; each resumes on its
own. The bundle gives every occurrence of a SIRET the company metadata of its first occurrence
in project order, in every part, so the import order does not change company metadata.

```sh
node --import tsx scripts/onagre/write-bundle.mjs staging backups/onagre/migration/full/projects backups/onagre/staging-bundle-YYYYMMDD/bundle.json.gz reviewed-cutoff-name 2
```

The header carries no species reference rows: staging already holds the local reference tables,
and a project that needs a missing row fails on its own in the import report.

Run in a foreground Scalingo one-off container on `pitchou-staging` in
`osc-secnum-fr1`, uploading the bundle with `scalingo run --file`. Quote the whole command, or
the Scalingo CLI reads `--import` as its own flag. The deployed image drops the root development
dependencies, so run through `@pitchou/database`, which ships `tsx`, as `scripts/start.sh` does,
with absolute paths. The entry point
pins the database, bucket and staging email protection, and accepts only a bundle
whose header names staging (`write-bundle.mjs staging`). Production has its own
entry point and runbook: [PRODUCTION.md](PRODUCTION.md). Example commands, run
from the operator machine:

```sh
scalingo --region osc-secnum-fr1 --app pitchou-staging run --file bundle-part-1-of-2.json.gz "pnpm --filter @pitchou/database exec node --import tsx /app/scripts/onagre/staging-import.mjs /tmp/uploads/bundle-part-1-of-2.json.gz SHA256 20"
scalingo --region osc-secnum-fr1 --app pitchou-staging run --file bundle-part-1-of-2.json.gz "pnpm --filter @pitchou/database exec node --import tsx /app/scripts/onagre/staging-import.mjs --apply /tmp/uploads/bundle-part-1-of-2.json.gz SHA256"
```

Repeat both commands for each following part, with its own file and SHA256.

The first command rolls back database changes and checks the first 20 projects.
Omit the limit for a complete dry run. Both modes import batches of 20 projects,
each in its own transaction: the dry run rolls it back, apply commits it. No lock
is held between batches. A failed batch is retried project by project, and the
failures are collected without stopping the run. A project that failed on a lock
or statement timeout (`55P03`, `57014`), a deadlock (`40P01`) or a serialisation
failure (`40001`) needs no reconciliation: the final message counts these
failures apart, and rerunning the same command retries them. A lost database connection
(SQLSTATE class `08`, `57P01`, `ECONNRESET`…) stops the run with a clear message
instead: rerun the same command to resume. Existing data is never deleted.
The bundles `write-bundle.mjs` writes carry no species reference rows: each
impact's species must already be in the target's `espece_protegee` list, or its
project fails with `Species or impact reference no longer matches the proposal`.
Same-SIRET metadata is normalised to the first prepared occurrence across all
parts, as in the full local importer.

Progress is recorded transactionally in `onagre_import.import_progress`, one row
per committed project. Its `progress_sha256` column holds the run's
`progressSha256`, not the bundle SHA256: the hash of the bundle SHA256, the
importer version and the attachment manifest, so a new manifest imports every
project again. (Earlier runs named this column `bundle_sha256`; the importer
renames it.) Rerunning the exact bundle resumes committed projects; the
underlying importer preserves human edits and rejects unowned conflicts. A
project recorded as done whose `projet` disappeared, as after a database
reset that kept `onagre_import`, stops the resume with an explicit error.

Onagre attachments are uploaded before their database transaction commits. A
failed commit can leave unreferenced objects; it cannot leave a committed missing
attachment.

## Reports

Each run writes its own report to the private staging bucket,
`onagre-import/<bundle-sha256>/<mode>-<startedAt>.json`, when it starts, every 25
batches, on error and at the end; a later run never overwrites it. The logs show
only counters: one summary line per batch, then a final line with the totals,
the number of failures and the report key. Names and messages stay in the report.
Download the reports before any start of `pitchou-staging`, which deletes them.
List the reports of the app's bucket, or print one, from a one-off container:

```sh
cd "$(git rev-parse --show-toplevel)"
mkdir -p backups/onagre/staging-reports
scalingo --region osc-secnum-fr1 --app pitchou-staging run --silent "pnpm --filter @pitchou/database exec node --import tsx /app/scripts/onagre/bundle-import/reports.mjs staging list" > backups/onagre/staging-reports/reports.tsv
scalingo --region osc-secnum-fr1 --app pitchou-staging run --silent "pnpm --filter @pitchou/database exec node --import tsx /app/scripts/onagre/bundle-import/reports.mjs staging get onagre-import/SHA256/apply-STARTED_AT.json" > backups/onagre/staging-reports/apply-STARTED_AT.json
jq -e . backups/onagre/staging-reports/apply-STARTED_AT.json > /dev/null
```

`list` prints one line per report, `<last modified> <size> <key>`, in key order,
and accepts a bundle SHA256 to list only its
reports; `get` accepts only a report key. They write under the root of the repository,
whose `backups/` is ignored by git. `jq` fails if the CLI mixed anything into
the JSON. The report holds:

- `mode`, `environment`, `bundleSha256`, `progressSha256`, `reviewedThrough`,
  `part`, `startedAt`, `finishedAt`, and `error` when the run stopped;
- the counters `projects`, `demandes`, `resumed`, `created`, `updated`,
  `deleted`, `preservedEdits` and `batches`;
- `failures`: one entry per project not imported, with its `projectKey`,
  `message`, `code` and, for duplicate candidates, `reconciliation`;
- `demandeDetails`: one entry per demande whose replay updated fields, kept
  local edits or deletions, retained records removed from the source, or left it
  without its own instructor group: `dossierId`, `sourceKey`, `updated` and
  `preserved` (`<sourceKey>.<field>`), `deleted`, `retainedRemovedRecords` and
  `serviceGroup`;
- `enrichment`: the attachments of each demande without an original file
  (`unavailableAttachments`) or not linked because of a filename `conflicts`.

[IMPORT-REFERENCE.md](IMPORT-REFERENCE.md#reading-the-import-report) explains how to read
duplicates, updated and preserved fields, deletions and service groups, and gives SQL listing
the fields changed in Pitchou since the import.

Check the final failure list, database counts, sample project membership, reviewer
access, attachments and both staging URLs before sharing the demonstration.
Research that has not passed semantic review must remain outside the bundle.
