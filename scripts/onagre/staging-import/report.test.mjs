import test from "node:test";
import assert from "node:assert/strict";
import { createReport, recordFailure, reportKey, tallyResults } from "./report.mjs";

const report = () =>
  createReport({
    apply: true,
    environment: "staging",
    sha256: "a".repeat(64),
    progressSha256: "b".repeat(64),
    bundle: { reviewedThrough: "cutoff" },
  });
const outcome = (sourceKey, status, preserved = []) => ({
  sourceKey,
  table: "dossier",
  targetId: "1",
  status,
  preserved,
});

test("each demande with local edits, deletions, removals or a service group is detailed", () => {
  const value = report();
  const projectOutcome = outcome("onagre-national:projet:1", "unchanged", ["name"]);
  tallyResults(value, [
    {
      dossierId: 10,
      sourceKey: "onagre-national:demandes:10",
      projectKey: "onagre-national:projet:1",
      projectOutcome,
      outcomes: [
        outcome("onagre-national:demandes:10", "updated", ["description"]),
        outcome("onagre-national:demandes:10:decision", "deleted"),
        outcome("onagre-national:demandes:10:comment", "created"),
      ],
      retainedRemovedRecords: ["onagre-national:demandes:10:prescription"],
    },
    {
      dossierId: 11,
      sourceKey: "onagre-national:demandes:11",
      projectKey: "onagre-national:projet:1",
      projectOutcome,
      outcomes: [outcome("onagre-national:demandes:11", "unchanged")],
      retainedRemovedRecords: [],
      serviceGroup: { status: "without_group", reason: "unmapped_service", servicesid: "7" },
    },
    {
      dossierId: 12,
      sourceKey: "onagre-national:demandes:12",
      projectKey: "onagre-national:projet:2",
      projectOutcome: outcome("onagre-national:projet:2", "unchanged"),
      outcomes: [outcome("onagre-national:demandes:12", "unchanged")],
      retainedRemovedRecords: [],
    },
  ]);
  assert.deepEqual(value.demandeDetails, [
    {
      dossierId: 10,
      sourceKey: "onagre-national:demandes:10",
      preserved: ["onagre-national:projet:1.name", "onagre-national:demandes:10.description"],
      deleted: ["onagre-national:demandes:10:decision"],
      retainedRemovedRecords: ["onagre-national:demandes:10:prescription"],
      serviceGroup: null,
    },
    {
      dossierId: 11,
      sourceKey: "onagre-national:demandes:11",
      preserved: [],
      deleted: [],
      retainedRemovedRecords: [],
      serviceGroup: { status: "without_group", reason: "unmapped_service", servicesid: "7" },
    },
  ]);
  assert.deepEqual(
    [value.demandes, value.created, value.updated, value.deleted, value.preservedEdits],
    [3, 1, 1, 1, 2],
  );
});

test("a failure keeps the look-alike Pitchou dossiers that stopped the project", () => {
  const value = report();
  const reconciliation = [
    {
      projectId: "1",
      projectName: "Projet",
      candidates: [
        {
          dossierId: 42,
          reasons: ["project_reference"],
          demandeIds: [],
          reference: "2024-03-13f-00510",
          name: "Projet",
        },
      ],
    },
  ];
  const entry = { project: { identity: { key: "onagre-national:projet:1" } } };
  recordFailure(value, entry, Object.assign(new Error("reconcile"), { reconciliation }));
  recordFailure(value, entry, Object.assign(new Error("conflict"), { code: "23505" }));
  assert.deepEqual(value.failures, [
    {
      projectKey: entry.project.identity.key,
      message: "reconcile",
      code: undefined,
      reconciliation,
    },
    { projectKey: entry.project.identity.key, message: "conflict", code: "23505" },
  ]);
});

test("each run has its own report object", () => {
  const first = { ...report(), startedAt: "2026-12-10T19:40:00.000Z" };
  assert.equal(
    reportKey(first),
    `onagre-import/${"a".repeat(64)}/apply-2026-12-10T19-40-00.000Z.json`,
  );
  assert.notEqual(reportKey(first), reportKey({ ...first, startedAt: "2026-12-10T19:40:00.001Z" }));
  assert.notEqual(reportKey(first), reportKey({ ...first, mode: "dry-run" }));
});
