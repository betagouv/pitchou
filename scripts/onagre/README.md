# Onagre import scripts

These scripts import the prepared Onagre projects into Pitchou. The preparation
tools (dump explorer, correspondence review, duplicate review, `prepare-*` scripts)
live on the `feat/onagre-workspace` branch.

- [LOCAL-IMPORT.md](LOCAL-IMPORT.md): prepared project format, local import and
  duplicate detection (`reconcile.mjs`).
- [STAGING.md](STAGING.md): bundle (`staging-bundle.mjs`) and import on staging
  (`staging-import.mjs`).

The `onagre_import` schema is created by the importer. It holds the import
registry (`identity`) and the import progress (`import_progress`). Keep it after
the import: it is required to replay corrections, attach Onagre files later and
know what the import wrote. Never drop it or edit it by hand; the only exception
is the reviewed conflict resolution described in
[LOCAL-IMPORT.md](LOCAL-IMPORT.md#resolving-a-conflict).
