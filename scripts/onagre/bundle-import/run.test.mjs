import { createHash } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { progressHash } from "./progress.mjs";
import { reportKey } from "./report.mjs";
import { run } from "./run.mjs";

const sha256 = "a".repeat(64);
test("a project-wide routing checkpoint cannot skip per-demande assignment on replay", () => {
  const previous = createHash("sha256")
    .update(JSON.stringify([sha256, "onagre-consultations-and-dn-v2", []]))
    .digest("hex");
  assert.notEqual(progressHash(sha256, new Map()), previous);
});

const emptyBundle = {
  reviewedThrough: "cutoff",
  references: [],
  projects: async function* () {},
};

function setup({ begin = async () => {}, report = async () => {} } = {}) {
  const events = [],
    saved = [],
    logs = [],
    errors = [];
  const client = {
    // As the guarded production connection marks its client.
    environment: "production",
    begin: async () => {
      events.push("begin");
      await begin();
    },
    query: async () => ({ rows: [], rowCount: 0 }),
    finish: async () => {},
  };
  const objects = {
    upload: async () => {},
    report: async (value) => {
      events.push("report");
      saved.push(structuredClone(value));
      await report(saved.length);
    },
  };
  const started = run({
    client,
    objects,
    bundle: emptyBundle,
    sha256,
    apply: true,
    attachments: new Map(),
    environment: "production",
    log: (line) => logs.push(line),
    logError: (error) => errors.push(error),
  });
  return { started, events, saved, logs, errors };
}

test("a run stopped before its first checkpoint has already saved its report", async () => {
  // A database that never answers stands for a container stopped during the first batch.
  const { events, saved } = setup({ begin: () => new Promise(() => {}) });
  await setImmediate();
  assert.deepEqual(events, ["report", "begin"]);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].progressSha256, progressHash(sha256, new Map()));
  assert.equal(saved[0].finishedAt, undefined);
});

test("the log shows the run summary and its report key, not the report", async () => {
  const { started, saved, logs } = setup();
  await started;
  assert.equal(saved.length, 2);
  assert(saved[1].finishedAt);
  const summary = JSON.parse(logs.at(-1));
  assert.equal(summary.reportKey, reportKey(saved[1]));
  assert.equal(summary.failures, 0);
  for (const field of ["demandeDetails", "enrichment", "references", "progressSha256"])
    assert(!Object.hasOwn(summary, field), field);
});

test("a run error stays visible when its report cannot be saved either", async () => {
  const original = new Error("database unavailable");
  const failure = new Error("bucket unavailable");
  const { started, errors } = setup({
    begin: async () => {
      throw original;
    },
    report: async (count) => {
      if (count > 1) throw failure;
    },
  });
  await assert.rejects(started, (error) => {
    assert(error instanceof AggregateError);
    assert.deepEqual(error.errors, [original, failure]);
    assert.match(error.message, /database unavailable.*could not be saved.*bucket unavailable/u);
    return true;
  });
  assert.deepEqual(errors, [original]);
});

test("a run error is logged, saved in the report, then rethrown", async () => {
  const original = new Error("database unavailable");
  const { started, saved, logs, errors } = setup({
    begin: async () => {
      throw original;
    },
  });
  await assert.rejects(started, original);
  assert.deepEqual(errors, [original]);
  assert.equal(saved.at(-1).error, "database unavailable");
  assert.equal(JSON.parse(logs.at(-1)).error, "database unavailable");
});
