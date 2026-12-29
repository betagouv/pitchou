import assert from "node:assert/strict";
import { importSamples } from "./run.mjs";
import { projectForSample } from "./fixtures.mjs";
import { getReviewer } from "./routing.mjs";
import { openVerification } from "./disposable.mjs";
const { client, email } = await openVerification(process.argv.slice(2), "verifier@example.test");
try {
  const reviewer = await getReviewer(client, email);
  assert(reviewer);
  const sourceId = String(Date.now()),
    key = `onagre-national:demandes:${sourceId}`;
  const sample = {
    formatVersion: 1,
    identity: { sourceInstance: "onagre-national", sourceTable: "demandes", sourceId, key },
    proposal: {
      dossier: {
        source: "onagre",
        onagre_demande_identifier: `synthetic-${sourceId}`,
        name: "Synthetic import test",
        depot_date: null,
        ddep_depot_date: "2020-02-01",
        description: null,
        main_activite: "energie-photovoltaique",
        communes: [{ name: "Synthetic commune", code: "75056", postalCode: "75001" }],
        departments: ["75"],
      },
      records: [
        {
          table: "decision_administrative",
          sourceKey: key + ":decision",
          values: { type: "Arrêté dérogation", signature_date: "2020-03-01" },
        },
        {
          table: "prescription",
          sourceKey: key + ":prescription",
          parentSourceKey: key + ":decision",
          values: { description: "Synthetic prescription", due_date: null },
        },
        {
          table: "commentaire",
          sourceKey: key + ":comment",
          values: { content: "Synthetic source comment" },
        },
        {
          table: "evenement_phase_dossier",
          sourceKey: key + ":phase",
          values: { phase: "Contrôle", timestamp: "2020-03-01T00:00:00.000Z" },
        },
      ],
    },
    issues: [],
    // The depot date rule reads the source projet row.
    source: {
      rows: {
        projet: [
          { projetid: sourceId, datereceptionprojet: null, codeprojet: "2099-01-01x-00001" },
        ],
      },
    },
  };
  const run = async (value = sample) =>
    (await importSamples(client, [projectForSample(value)], reviewer.email))[0];
  const first = await run();
  assert.equal(first.outcomes.filter((o) => o.status === "created").length, 6);
  const location = (
    await client.query("SELECT communes, departments FROM dossier WHERE id=$1", [first.dossierId])
  ).rows[0];
  assert.deepEqual(location.communes, sample.proposal.dossier.communes);
  assert.deepEqual(location.departments, sample.proposal.dossier.departments);
  const activity = (
    await client.query(
      `SELECT d.main_activite, a.code, a.label FROM dossier d
       JOIN activite_label l ON l.label=d.main_activite AND NOT l.needs_review
       JOIN activite a ON a.code=l.activite_code WHERE d.id=$1`,
      [first.dossierId],
    )
  ).rows[0];
  assert.equal(activity.code, "energie-photovoltaique");
  assert.equal(activity.main_activite, activity.label);
  assert.equal(sample.proposal.dossier.main_activite, "energie-photovoltaique");
  const withLabel = structuredClone(sample);
  withLabel.proposal.dossier.main_activite = activity.label;
  assert((await run(withLabel)).outcomes.every((o) => o.status === "unchanged"));
  const unknownActivity = structuredClone(sample);
  unknownActivity.proposal.dossier.main_activite = "synthetic-unknown-activity";
  await assert.rejects(() => run(unknownActivity), /existing reviewed Pitchou activity/u);
  const second = await run();
  assert.equal(first.dossierId, second.dossierId);
  assert(second.outcomes.every((o) => o.status === "unchanged"));
  assert.deepEqual(
    first.outcomes.map((o) => o.targetId),
    second.outcomes.map((o) => o.targetId),
  );
  const recordedAt = async () =>
    (
      await client.query(
        "SELECT recorded_at FROM evenement_phase_dossier WHERE dossier=$1 AND phase=$2",
        [first.dossierId, "Contrôle"],
      )
    ).rows[0].recorded_at.toISOString();
  const originalRecordingTime = await recordedAt();
  sample.proposal.records[3].values.timestamp = null;
  assert.equal((await run()).outcomes.filter((o) => o.status === "updated").length, 1);
  assert((await run()).outcomes.every((o) => o.status === "unchanged"));
  assert.equal(
    (
      await client.query("SELECT timestamp FROM evenement_phase_dossier WHERE dossier=$1", [
        first.dossierId,
      ])
    ).rows[0].timestamp,
    null,
  );
  assert.equal(await recordedAt(), originalRecordingTime);
  sample.proposal.dossier.ddep_depot_date = "2020-02-02";
  sample.proposal.records[1].values.description = "Corrected prescription";
  sample.proposal.records[3].values.timestamp = "2020-03-02T00:00:00.000Z";
  const changed = await run();
  assert.equal(changed.outcomes.filter((o) => o.status === "updated").length, 3);
  assert.equal(await recordedAt(), originalRecordingTime);
  sample.proposal.dossier.communes[0].postalCode = "75002";
  assert.equal((await run()).outcomes[0].status, "updated");
  assert.deepEqual(
    (await client.query("SELECT communes FROM dossier WHERE id=$1", [first.dossierId])).rows[0]
      .communes,
    sample.proposal.dossier.communes,
  );
  assert((await run()).outcomes.every((o) => o.status === "unchanged"));
  const invalidLocation = structuredClone(sample);
  invalidLocation.proposal.dossier.departments = { code: "75" };
  await assert.rejects(() => run(invalidLocation), /Invalid location/u);
  assert.equal(
    (await client.query("SELECT ddep_depot_date FROM dossier WHERE id=$1", [first.dossierId]))
      .rows[0].ddep_depot_date,
    "2020-02-02",
  );
  await client.query("UPDATE dossier SET name=$2 WHERE id=$1", [first.dossierId, "Manual title"]);
  const preserved = await run();
  assert.deepEqual(preserved.outcomes[0].preserved, ["name"]);
  await client.query("SAVEPOINT conflict");
  const conflict = structuredClone(sample);
  conflict.proposal.dossier.name = "Conflicting source";
  await assert.rejects(() => run(conflict), /Conflict/u);
  await client.query("ROLLBACK TO SAVEPOINT conflict");
  assert.equal(
    (await client.query("SELECT name FROM dossier WHERE id=$1", [first.dossierId])).rows[0].name,
    "Manual title",
  );
  const child = first.outcomes.find((o) => o.table === "prescription");
  await client.query("UPDATE prescription SET description=$2 WHERE id=$1", [
    child.targetId,
    "Manual prescription",
  ]);
  const childConflict = structuredClone(sample);
  childConflict.proposal.dossier.description = "Must roll back";
  childConflict.proposal.records[1].values.description = "Conflicting child";
  await client.query("SAVEPOINT child_conflict");
  await assert.rejects(() => run(childConflict), /Conflict/u);
  await client.query("ROLLBACK TO SAVEPOINT child_conflict");
  assert.equal(
    (await client.query("SELECT description FROM dossier WHERE id=$1", [first.dossierId])).rows[0]
      .description,
    null,
  );
  await client.query("INSERT INTO commentaire (dossier,content) VALUES ($1,$2)", [
    first.dossierId,
    "Unowned manual comment",
  ]);
  const removed = structuredClone(sample);
  removed.proposal.records = removed.proposal.records.filter((r) => r.table !== "commentaire");
  assert((await run(removed)).retainedRemovedRecords.includes(key + ":comment"));
  assert.equal(
    Number(
      (await client.query("SELECT count(*) FROM commentaire WHERE dossier=$1", [first.dossierId]))
        .rows[0].count,
    ),
    2,
  );
  // Records deleted in Pitchou stay deleted: replay reports them, even when the source changes, and
  // never recreates them. Deleting a decision also deletes its prescriptions, new ones included.
  await client.query("SAVEPOINT deleted_records");
  const imported = Object.fromEntries(first.outcomes.map((o) => [o.table, o.targetId]));
  await client.query("DELETE FROM decision_administrative WHERE id=$1", [
    imported.decision_administrative,
  ]);
  await client.query("DELETE FROM commentaire WHERE id=$1", [imported.commentaire]);
  await client.query("DELETE FROM evenement_phase_dossier WHERE dossier=$1", [first.dossierId]);
  const amended = structuredClone(sample);
  amended.proposal.records[0].values.signature_date = "2020-03-05";
  amended.proposal.records[2].values.content = "Corrected source comment";
  amended.proposal.records.push({
    table: "prescription",
    sourceKey: key + ":new-prescription",
    parentSourceKey: key + ":decision",
    values: { description: "New prescription", due_date: null },
  });
  for (const replay of [await run(amended), await run(amended)]) {
    assert.deepEqual(
      replay.outcomes
        .filter((o) => o.status === "deleted")
        .map((o) => o.sourceKey)
        .sort(),
      ["comment", "decision", "new-prescription", "phase", "prescription"].map(
        (suffix) => `${key}:${suffix}`,
      ),
    );
    assert.deepEqual(replay.retainedRemovedRecords, []);
  }
  assert.deepEqual(
    (
      await client.query(
        `SELECT (SELECT count(*)::int FROM decision_administrative WHERE dossier=$1) AS decisions,
           (SELECT count(*)::int FROM commentaire WHERE dossier=$1 AND content LIKE '%source comment') AS comments,
           (SELECT count(*)::int FROM evenement_phase_dossier WHERE dossier=$1) AS phases`,
        [first.dossierId],
      )
    ).rows,
    [{ decisions: 0, comments: 0, phases: 0 }],
  );
  await client.query("ROLLBACK TO SAVEPOINT deleted_records");
  // A look-alike DN dossier created after the import (same Onagre code, project name and
  // department) neither blocks a correction replay nor is adopted by it.
  const lookAlike = (
    await client.query(
      `INSERT INTO dossier (name, source, onagre_demande_identifier, departments)
       VALUES ('Synthetic import test', 'demarche_numerique', $1, '["75"]') RETURNING id`,
      [sample.proposal.dossier.onagre_demande_identifier],
    )
  ).rows[0].id;
  sample.proposal.dossier.description = "Corrected after the look-alike";
  const corrected = await run();
  assert.equal(corrected.dossierId, first.dossierId);
  assert.equal(corrected.outcomes[0].status, "updated");
  assert.deepEqual(
    (
      await client.query(
        `SELECT d.source, m.dossier AS member,
           (SELECT count(*)::int FROM onagre_import.identity WHERE target_id=d.id::text) AS owned
         FROM dossier d LEFT JOIN edge_dossier__projet m ON m.dossier=d.id WHERE d.id=$1`,
        [lookAlike],
      )
    ).rows,
    [{ source: "demarche_numerique", member: null, owned: 0 }],
  );
  // A new demande of the same project is still checked against it.
  const newSibling = structuredClone(sample);
  newSibling.identity = { ...newSibling.identity, sourceId: `${sourceId}2`, projetId: sourceId };
  newSibling.identity.key = `onagre-national:demandes:${newSibling.identity.sourceId}`;
  newSibling.proposal.dossier.onagre_demande_identifier += "-2";
  newSibling.proposal.records = [];
  await client.query("SAVEPOINT new_sibling");
  await assert.rejects(
    () => run(newSibling),
    (error) => error.reconciliation?.[0].candidates.some((c) => c.dossierId === lookAlike),
  );
  await client.query("ROLLBACK TO SAVEPOINT new_sibling");
  const duplicate = structuredClone(sample);
  duplicate.identity.sourceId += "1";
  duplicate.identity.key += "1";
  await client.query(
    "DELETE FROM onagre_import.identity WHERE table_name='dossier' AND target_id=$1",
    [String(first.dossierId)],
  );
  // The duplicate preflight refuses it before prepareDossier's own unowned-dossier guard.
  await assert.rejects(() => run(duplicate), /require reconciliation/u);
  console.log(
    "Passed PostgreSQL checks: stable dossier and child IDs, replay, field and phase updates, local edits, parent/child conflicts, transaction rollback, retained removals, unowned rows, duplicate refusal. All test data rolled back.",
  );
} finally {
  await client.end();
}
