import test from "node:test";
import assert from "node:assert/strict";
import { batches, checkpointEvery, isConnectionError } from "./batches.mjs";
import { createReport } from "./report.mjs";

function fakeClient() {
  const events = [];
  return {
    events,
    async begin() {
      events.push("begin");
    },
    async query(sql) {
      if (sql.includes("import_progress")) events.push("progress");
      return { rows: [], rowCount: 0 };
    },
    async finish(apply) {
      events.push(apply ? "commit" : "rollback");
    },
  };
}
const entry = (id) => ({ project: { identity: { key: `onagre-national:projet:${id}` } } });
const result = (project) => ({
  dossierId: Number(project.identity.key.split(":").at(-1)),
  sourceKey: project.identity.key,
  projectKey: project.identity.key,
  projectOutcome: { sourceKey: project.identity.key, status: "unchanged", preserved: [] },
  outcomes: [{ sourceKey: project.identity.key, status: "created", preserved: [] }],
  retainedRemovedRecords: [],
});
function setup({ apply, fail = () => undefined }) {
  const client = fakeClient();
  const report = createReport({
    apply,
    environment: "staging",
    sha256: "a".repeat(64),
    progressSha256: "b".repeat(64),
    bundle: { reviewedThrough: "cutoff" },
  });
  const imported = [],
    logs = [],
    saved = [];
  const flush = batches({
    client,
    objects: {
      upload: async () => {},
      report: async (value) => saved.push(structuredClone(value)),
    },
    environment: "staging",
    progressSha256: report.progressSha256,
    apply,
    report,
    log: (line) => logs.push(JSON.parse(line)),
    importProjects: async (_client, projects) => {
      imported.push(projects.map((project) => project.identity.key.split(":").at(-1)));
      for (const project of projects) {
        const error = fail(project.identity.key);
        if (error) throw error;
      }
      return projects.map(result);
    },
  });
  return { client, report, flush, imported, logs, saved };
}
const reconciliation = Object.assign(new Error("Existing Pitchou records require reconciliation"), {
  reconciliation: [{ projectId: "2", candidates: [{ dossierId: 42 }] }],
});

test("a dry run rolls back every batch and collects failures instead of stopping", async () => {
  const { client, report, flush, imported } = setup({
    apply: false,
    fail: (key) => (key.endsWith(":2") ? reconciliation : undefined),
  });
  await flush([entry(1), entry(2), entry(3)]);
  await flush([entry(4)]);
  assert.deepEqual(imported, [["1", "2", "3"], ["1"], ["2"], ["3"], ["4"]]);
  assert.equal(client.events.filter((event) => event === "begin").length, 5);
  assert.equal(client.events.filter((event) => event === "rollback").length, 5);
  assert(!client.events.includes("commit") && !client.events.includes("progress"));
  assert.equal(report.projects, 3);
  assert.deepEqual(report.failures, [
    {
      projectKey: "onagre-national:projet:2",
      message: reconciliation.message,
      code: undefined,
      reconciliation: reconciliation.reconciliation,
    },
  ]);
});

test("apply commits each batch with its progress", async () => {
  const { client, report, flush } = setup({ apply: true });
  await flush([entry(1), entry(2)]);
  assert.deepEqual(
    client.events.filter((event) => event !== "progress"),
    ["begin", "commit"],
  );
  assert.equal(client.events.filter((event) => event === "progress").length, 2);
  assert.equal(report.projects, 2);
});

test("a lost database connection stops the run instead of failing every project", async () => {
  for (const apply of [true, false]) {
    const { report, flush, imported } = setup({
      apply,
      fail: () => Object.assign(new Error("terminating connection"), { code: "57P01" }),
    });
    await assert.rejects(flush([entry(1), entry(2)]), /Lost the database connection \(57P01\)/u);
    assert.deepEqual(imported, [["1", "2"]]);
    assert.deepEqual(report.failures, []);
  }
});

test("connection errors are told apart from project failures", () => {
  for (const error of [
    { code: "08006" },
    { code: "08P01" },
    { code: "57P01" },
    { code: "ECONNRESET" },
    { message: "Connection terminated unexpectedly" },
    { name: "KnexTimeoutError", message: "Timeout acquiring a connection." },
    { message: "COMMIT failed", cause: { code: "ETIMEDOUT" } },
  ])
    assert.equal(isConnectionError(error), true, JSON.stringify(error));
  for (const error of [
    { code: "23505" },
    { code: "40001" },
    { code: "57014" },
    { code: "55P03" },
    { message: "Conflict for onagre-national:demandes:1: name" },
  ])
    assert.equal(isConnectionError(error), false, JSON.stringify(error));
});

test("each batch logs a summary; the full report is only saved at checkpoints", async () => {
  const { flush, logs, saved } = setup({ apply: true });
  for (let index = 1; index <= checkpointEvery; index++) await flush([entry(index)]);
  assert.equal(logs.length, checkpointEvery);
  assert.deepEqual(Object.keys(logs[0]).sort(), [
    "batch",
    "created",
    "deleted",
    "demandes",
    "failures",
    "newFailures",
    "preservedEdits",
    "projects",
    "resumed",
    "size",
    "updated",
  ]);
  assert.equal(logs.at(-1).projects, checkpointEvery);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].projects, checkpointEvery);
});
