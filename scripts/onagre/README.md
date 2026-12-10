# Onagre import scripts

These scripts import the prepared Onagre projects into Pitchou. The preparation
tools (dump explorer, correspondence review, duplicate review, `prepare-*` scripts)
live on the `feat/onagre-workspace` branch.

- [LOCAL-IMPORT.md](LOCAL-IMPORT.md): prepared project format, local import and
  duplicate detection (`reconcile.mjs`).
- [STAGING.md](STAGING.md): bundle (`write-bundle.mjs staging`) and import on
  staging (`staging-import.mjs`).
- [PRODUCTION.md](PRODUCTION.md): production runbook, with its bundle
  (`write-bundle.mjs production`) and entry point (`production-import.mjs`).

`staging-import.mjs` and `production-import.mjs` share the bundle runner in
`bundle-import/`; each accepts only its own environment and bundles written for
it. `bundle-import/reports.mjs` lists and prints their run reports from the
app's bucket, and `porteur-proposal.mjs` prints the porteur a replay compares,
for the conflict procedure.

The `onagre_import` schema is created by the importer. It holds the import
registry (`identity`) and the import progress (`import_progress`). Keep it after
the import: it is required to replay corrections, attach Onagre files later and
know what the import wrote. Never drop it. Edit it by hand only with the
reviewed recipes of [Resolving a conflict](LOCAL-IMPORT.md#resolving-a-conflict):
a field or species impacts changed on both sides, a species impact removed from
the source, a porteur changed on both sides, a reassigned contact.
`local-import/conflicts.test.mjs` runs these recipes as written.
