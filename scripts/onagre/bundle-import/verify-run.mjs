import assert from "node:assert/strict";
import { disposableClient } from "../local-import/disposable.mjs";
import { projectForSample } from "../local-import/fixtures.mjs";
import { hash } from "./bundle.mjs";
import { progressHash } from "./progress.mjs";
import { reportKey } from "./report.mjs";
import { run } from "./run.mjs";

const [mode, target, ...extra] = process.argv.slice(2);
if (mode !== "--disposable" || ![undefined, "--production"].includes(target) || extra.length > 0)
  throw new Error("Usage: verify-run.mjs --disposable [--production] (the runner commits batches)");
const environment = target ? "production" : "staging";
// In production mode the client is marked as the guarded production connection would mark it.
const client = await disposableClient(target ? "production" : undefined);
try {
  const sourceId = Date.now();
  const project = (offset) => {
    const id = String(sourceId + offset),
      key = `onagre-national:demandes:${id}`;
    return projectForSample({
      formatVersion: 1,
      identity: { sourceInstance: "onagre-national", sourceTable: "demandes", sourceId: id, key },
      proposal: {
        dossier: {
          source: "onagre",
          name: `Synthetic bundle project ${offset}`,
          onagre_demande_identifier: `2099-run-${id}-001`,
          depot_date: null,
          departments: ["75"],
        },
        records: [
          {
            table: "decision_administrative",
            sourceKey: `${key}:decision`,
            values: { type: "Arrêté dérogation", signature_date: "2020-03-01" },
          },
        ],
      },
      issues: [],
      source: {
        rows: { projet: [{ projetid: id, datereceptionprojet: null, codeprojet: `2099-${id}` }] },
      },
    });
  };
  const [a, b, c] = [1, 2, 3].map(project);
  const bundleOf = (...projects) => ({
    reviewedThrough: "synthetic",
    references: [],
    projects: async function* () {
      for (const value of projects)
        yield { project: value, sha256: hash(JSON.stringify(value)), sourceSha256: "0".repeat(64) };
    },
  });
  const reports = new Map();
  const objects = {
    upload: async () => {},
    report: async (value) => reports.set(reportKey(value), structuredClone(value)),
  };
  const between = [];
  const log = (line) => {
    // Project names and candidates stay in the private report, out of the application logs.
    assert.doesNotMatch(line, /Synthetic bundle project|Look-alike/u);
    if (!line.includes('"batch"')) return;
    // Between batches no transaction, and therefore no lock, is left open.
    assert.throws(() => client.trx, /active import transaction/u);
    between.push(JSON.parse(line));
  };
  // The runs expected to stop log their error; the assertions below check it.
  const stopped = [];
  const runBundle = (bundle, sha256, apply, runEnvironment = environment) =>
    run({
      client,
      objects,
      bundle,
      sha256,
      apply,
      attachments: new Map(),
      log,
      logError: (error) => stopped.push(error),
      environment: runEnvironment,
    });
  const sql = async (text, values) => {
    await client.begin();
    try {
      return (await client.query(text, values)).rows;
    } finally {
      await client.finish(true);
    }
  };
  // A progress table created by an earlier version, with its misleading column name.
  await sql("CREATE SCHEMA onagre_import");
  await sql(`CREATE TABLE onagre_import.import_progress (bundle_sha256 text NOT NULL,
    project_key text NOT NULL, completed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (bundle_sha256, project_key))`);
  // A Démarche Numérique dossier sharing project b's Onagre code.
  const [{ id: lookAlike }] = await sql(
    "INSERT INTO dossier (name, source, onagre_demande_identifier) VALUES ('Look-alike','demarche_numerique',$1) RETURNING id",
    [b.demandes[0].source.rows.projet[0].codeprojet],
  );
  const first = "a".repeat(64);
  const projectCount = async () =>
    Number((await sql("SELECT count(*) FROM dossier_projet"))[0].count);
  const queuedEmails = async () =>
    Number((await sql("SELECT count(*) FROM email_notification_outbox"))[0].count);
  const emailsBefore = await queuedEmails();

  // The client of one environment never runs an import for another.
  await assert.rejects(
    runBundle(bundleOf(a), first, false, target ? "staging" : "production"),
    /Unsupported import environment/u,
  );

  // The dry run checks every project, keeps going after a failure and commits nothing.
  await assert.rejects(runBundle(bundleOf(a, b, c), first, false), /1 projects require/u);
  const dryRun = [...reports.values()].at(-1);
  assert.equal(dryRun.mode, "dry-run");
  assert.equal(dryRun.environment, environment);
  assert.equal(dryRun.projects, 2);
  assert.deepEqual(
    dryRun.failures.map((failure) => [
      failure.projectKey,
      failure.reconciliation[0].candidates.map((candidate) => candidate.dossierId),
    ]),
    [[b.identity.key, [lookAlike]]],
  );
  assert.equal(await projectCount(), 0);
  assert.deepEqual(between.at(-1).newFailures, 1);

  // Apply commits the other projects and their progress, under the renamed column.
  await assert.rejects(runBundle(bundleOf(a, b, c), first, true), /1 projects require/u);
  assert.equal(await projectCount(), 2);
  const progressSha256 = progressHash(first, new Map());
  assert.equal(
    (
      await sql(
        "SELECT count(*)::int AS count FROM onagre_import.import_progress WHERE progress_sha256=$1",
        [progressSha256],
      )
    )[0].count,
    2,
  );
  // Imported dossiers are not arrivals: no notification, and no email queued.
  assert.deepEqual(
    await sql(
      `SELECT dossier FROM notification_arrival WHERE dossier::text IN (
        SELECT target_id FROM onagre_import.identity WHERE table_name='dossier')`,
    ),
    [],
  );
  assert.equal(await queuedEmails(), emailsBefore);

  // A later bundle reports its updates, local edits and deletions per demande, in a new report.
  const [{ dossier: dossierA }] = await sql(
    "SELECT target_id::int AS dossier FROM onagre_import.identity WHERE source_key=$1 AND table_name='dossier'",
    [a.demandes[0].identity.key],
  );
  await sql(`UPDATE dossier SET departments='["76"]' WHERE id=$1`, [dossierA]);
  await sql("DELETE FROM decision_administrative WHERE dossier=$1", [dossierA]);
  const correctedA = structuredClone(a);
  correctedA.demandes[0].proposal.dossier.description = "Corrected description";
  await runBundle(bundleOf(correctedA), "c".repeat(64), true);
  const correction = [...reports.values()].at(-1);
  assert.deepEqual(correction.demandeDetails, [
    {
      dossierId: dossierA,
      sourceKey: a.demandes[0].identity.key,
      updated: [`${a.demandes[0].identity.key}.description`],
      preserved: [`${a.demandes[0].identity.key}.departments`],
      deleted: [`${a.demandes[0].identity.key}:decision`],
      retainedRemovedRecords: [],
      // No creator service in the fixture: the demande stays without a group.
      serviceGroup: {
        dossierId: dossierA,
        sourceKey: `${a.demandes[0].identity.key}:service-group`,
        status: "without_group",
        reason: correction.demandeDetails[0].serviceGroup.reason,
      },
    },
  ]);

  // Resuming skips the committed projects; every run kept its own report.
  await assert.rejects(runBundle(bundleOf(a, b, c), first, true), /1 projects require/u);
  assert.equal([...reports.values()].at(-1).resumed, 2);
  assert.equal(reports.size, 5);

  // A project recorded as done whose dossier_projet disappeared stops the resume.
  await sql(
    "INSERT INTO onagre_import.import_progress(progress_sha256,project_key) VALUES ($1,$2)",
    [progressSha256, "onagre-national:projet:0"],
  );
  await assert.rejects(
    runBundle(bundleOf(a, b, c), first, true),
    /1 project\(s\) recorded as imported by this bundle no longer have their dossier_projet \(first: onagre-national:projet:0\)/u,
  );
  assert.match(stopped.at(-1).message, /no longer have their dossier_projet/u);
  assert.match([...reports.values()].at(-1).error, /no longer have their dossier_projet/u);
  console.log(
    `Passed ${environment} runner checks: dry run without lasting transaction or commit, failures with look-alike candidates, renamed progress column, no notification or email, per-demande updates, local edits and deletions, one report per run, summary-only logs, resume, refusal of lost projects. The disposable database is dropped.`,
  );
} finally {
  await client.end();
}
