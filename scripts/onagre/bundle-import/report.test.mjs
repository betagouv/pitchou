import test from "node:test";
import assert from "node:assert/strict";
import {
  createReport,
  failureMessage,
  recordFailure,
  reportKey,
  runSummary,
  tallyResults,
} from "./report.mjs";

const report = () =>
  createReport({
    apply: true,
    environment: "staging",
    sha256: "a".repeat(64),
    progressSha256: "b".repeat(64),
    bundle: { reviewedThrough: "cutoff" },
  });
const outcome = (sourceKey, status, preserved = [], updated = []) => ({
  sourceKey,
  table: "dossier",
  targetId: "1",
  status,
  preserved,
  updated,
});

test("each demande with updates, local edits, deletions, removals or a service group is detailed", () => {
  const value = report();
  const projectOutcome = outcome("onagre-national:projet:1", "updated", ["name"], ["label"]);
  tallyResults(value, [
    {
      dossierId: 10,
      sourceKey: "onagre-national:demandes:10",
      projectKey: "onagre-national:projet:1",
      projectOutcome,
      outcomes: [
        outcome("onagre-national:demandes:10", "updated", ["description"], ["ddep_depot_date"]),
        // Outcomes that never update fields, such as a deleted record, have no list.
        { ...outcome("onagre-national:demandes:10:decision", "deleted"), updated: undefined },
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
    {
      dossierId: 13,
      sourceKey: "onagre-national:demandes:13",
      projectKey: "onagre-national:projet:2",
      projectOutcome: outcome("onagre-national:projet:2", "unchanged"),
      outcomes: [
        outcome("onagre-national:demandes:13", "unchanged"),
        outcome("onagre-national:demandes:13:phase", "updated", [], ["timestamp"]),
      ],
      retainedRemovedRecords: [],
    },
  ]);
  assert.deepEqual(value.demandeDetails, [
    {
      dossierId: 10,
      sourceKey: "onagre-national:demandes:10",
      updated: ["onagre-national:projet:1.label", "onagre-national:demandes:10.ddep_depot_date"],
      preserved: ["onagre-national:projet:1.name", "onagre-national:demandes:10.description"],
      deleted: ["onagre-national:demandes:10:decision"],
      retainedRemovedRecords: ["onagre-national:demandes:10:prescription"],
      serviceGroup: null,
    },
    {
      dossierId: 11,
      sourceKey: "onagre-national:demandes:11",
      updated: [],
      preserved: [],
      deleted: [],
      retainedRemovedRecords: [],
      serviceGroup: { status: "without_group", reason: "unmapped_service", servicesid: "7" },
    },
    {
      dossierId: 13,
      sourceKey: "onagre-national:demandes:13",
      updated: ["onagre-national:demandes:13:phase.timestamp"],
      preserved: [],
      deleted: [],
      retainedRemovedRecords: [],
      serviceGroup: null,
    },
  ]);
  assert.deepEqual(
    [value.demandes, value.created, value.updated, value.deleted, value.preservedEdits],
    [4, 1, 2, 1, 2],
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

test("the final log line gives counters and the report key, never names", () => {
  const value = report();
  value.projects = 3;
  value.batches = 1;
  const entry = { project: { identity: { key: "onagre-national:projet:1" } } };
  const candidates = [{ dossierId: 42, name: "Nom de projet", reasons: ["project_reference"] }];
  recordFailure(
    value,
    entry,
    Object.assign(new Error("reconcile"), {
      reconciliation: [{ projectId: "1", projectName: "Nom de projet", candidates }],
    }),
  );
  recordFailure(value, entry, Object.assign(new Error("canceling statement"), { code: "57014" }));
  const summary = runSummary(value);
  assert.deepEqual(summary, {
    mode: "apply",
    environment: "staging",
    projects: 3,
    demandes: 0,
    resumed: 0,
    created: 0,
    updated: 0,
    deleted: 0,
    preservedEdits: 0,
    batches: 1,
    failures: 2,
    retryableFailures: 1,
    reportKey: reportKey(value),
  });
  assert.doesNotMatch(JSON.stringify(summary), /Nom de projet/u);
});

test("lock and statement timeouts are rerun, other failures require reconciliation", () => {
  const value = report();
  const entry = { project: { identity: { key: "onagre-national:projet:1" } } };
  const fail = (code) => recordFailure(value, entry, Object.assign(new Error("failed"), { code }));
  fail("55P03");
  fail("57014");
  assert.equal(
    failureMessage(value),
    `2 projects failed on a transient database error (55P03, 57014, 40P01, 40001): rerun the same command to retry them; see the retained report ${reportKey(value)}`,
  );
  fail(undefined);
  fail("23505");
  assert.match(
    failureMessage(value),
    /^2 projects require reconciliation; 2 projects failed on a transient database error .*: rerun the same command/u,
  );
});
