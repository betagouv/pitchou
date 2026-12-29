import assert from "node:assert/strict";
import { importSamples } from "./run.mjs";
import { projectForSample } from "./fixtures.mjs";
import { getReviewer } from "./routing.mjs";
import { openVerification } from "./disposable.mjs";

const { client: c, email } = await openVerification(
  process.argv.slice(2),
  "projects-verifier@example.test",
);
try {
  const reviewer = await getReviewer(c, email);
  const sourceId = String(Date.now());
  const project = projectForSample({
    formatVersion: 1,
    identity: {
      sourceInstance: "onagre-national",
      sourceTable: "demandes",
      sourceId,
      key: `onagre-national:demandes:${sourceId}`,
    },
    proposal: {
      dossier: {
        source: "onagre",
        name: "Synthetic project",
        onagre_demande_identifier: `group-test-${sourceId}`,
        depot_date: null,
        description: "First",
        primary_department: "21",
        departments: ["21"],
      },
      records: [],
    },
    source: { rows: { projet: [{ projetid: sourceId, codeprojet: "2099-01-01x-00001" }] } },
  });
  const sibling = structuredClone(project.demandes[0]);
  sibling.identity.sourceId = String(BigInt(sourceId) + 1n);
  sibling.identity.key = `onagre-national:demandes:${sibling.identity.sourceId}`;
  sibling.label = "Second demande";
  Object.assign(sibling.proposal.dossier, {
    description: "Second",
    onagre_demande_identifier: project.demandes[0].proposal.dossier.onagre_demande_identifier,
    primary_department: "71",
    departments: ["71"],
  });
  project.demandes.push(sibling);
  const groups = await c
    .trx("groupe_instructeurs")
    .insert([{ name: `Synthetic 21 ${sourceId}` }, { name: `Synthetic 71 ${sourceId}` }])
    .returning("id");
  await c.trx("group_routing_rule").insert(
    groups.map((group, index) => ({
      groupe_instructeurs: group.id,
      departments: [index ? "71" : "21"],
    })),
  );
  await c
    .trx("user_groupe")
    .insert(groups.map((group) => ({ user_id: reviewer.id, groupe_instructeurs: group.id })));
  const beforeMail = await c.trx("email_notification_outbox").count("*").first();
  const run = (input = project) => importSamples(c, [input], reviewer.email);
  const first = await importSamples(c, [project]);
  assert.equal(first.length, 2);
  assert.equal(first[0].projectId, first[1].projectId);
  const ids = first.map((row) => row.dossierId);
  assert.notEqual(ids[0], ids[1], "Repeated display codes must not merge distinct source IDs");
  assert.equal(
    (await c.trx("edge_dossier__projet").where({ projet: first[0].projectId })).length,
    2,
  );
  for (const [index, dossier] of ids.entries()) {
    const assigned = await c
      .trx("edge_groupe_instructeurs__dossier")
      .where({ dossier })
      .whereIn(
        "groupe_instructeurs",
        groups.map((group) => group.id),
      )
      .pluck("groupe_instructeurs");
    assert.deepEqual(assigned, [groups[index].id]);
  }
  assert.deepEqual(await c.trx("email_notification_outbox").count("*").first(), beforeMail);
  assert.deepEqual(await c.trx("notification_arrival").whereIn("dossier", ids), []);
  assert.deepEqual(await c.trx("dossier_user_access").whereIn("dossier", ids), []);
  assert.deepEqual(await c.trx("edge_personne_follows_dossier").whereIn("dossier", ids), []);
  await c.trx("edge_personne_follows_dossier").insert({ dossier: ids[0], personne: reviewer.id });
  const replay = await run();
  assert.deepEqual(
    replay.map((row) => [row.projectId, row.dossierId]),
    first.map((row) => [row.projectId, row.dossierId]),
  );
  assert.equal(
    (await c.trx("dossier_user_access").whereIn("dossier", ids).where({ user_id: reviewer.id }))
      .length,
    2,
  );
  assert(
    replay.every(
      (row) =>
        row.projectOutcome.status === "unchanged" &&
        row.outcomes.every((item) => item.status === "unchanged"),
    ),
  );
  assert.equal(
    (await c.trx("edge_personne_follows_dossier").where({ dossier: ids[0], personne: reviewer.id }))
      .length,
    1,
  );
  project.proposal.name = "Corrected project title";
  project.demandes[1].label = "Corrected label";
  project.demandes[1].proposal.dossier.description = "Corrected second demande";
  const changed = await run();
  assert.equal(changed[0].projectOutcome.status, "updated");
  for (const id of ids)
    assert.equal((await c.trx("dossier").where({ id }).first()).name, "Corrected project title");
  assert.equal((await c.trx("dossier").where({ id: ids[0] }).first()).description, "First");
  assert.equal(
    (await c.trx("dossier").where({ id: ids[1] }).first()).description,
    "Corrected second demande",
  );
  await c.trx("edge_dossier__projet").where({ dossier: ids[1] }).update({ label: "Manual label" });
  await c.trx("projet").where({ id: first[0].projectId }).update({ name: "Manual project" });
  await c
    .trx("edge_personne_follows_dossier")
    .where({ dossier: ids[0], personne: reviewer.id })
    .delete();
  const preserved = await run();
  assert(
    preserved[1].outcomes
      .find((row) => row.table === "edge_dossier__projet")
      .preserved.includes("label"),
  );
  assert(preserved[0].projectOutcome.preserved.includes("name"));
  assert.equal(
    (await c.trx("edge_personne_follows_dossier").where({ dossier: ids[0], personne: reviewer.id }))
      .length,
    0,
  );
  await c
    .trx("dossier_group_override")
    .insert(
      ids.map((dossier) => ({ dossier, groupe_instructeurs: groups[0].id, mode: "exclude" })),
    );
  await run();
  assert.equal(
    (
      await c
        .trx("edge_groupe_instructeurs__dossier")
        .whereIn("dossier", ids)
        .where({ groupe_instructeurs: groups[0].id })
    ).length,
    0,
  );
  assert.equal((await c.trx("dossier_group_override").whereIn("dossier", ids)).length, 2);
  const conflict = structuredClone(project);
  conflict.demandes[0].proposal.dossier.description = "Must roll back";
  conflict.demandes[1].label = "Source conflict";
  await c.query("SAVEPOINT conflicting_label");
  await assert.rejects(() => run(conflict), /Conflict for demande label/u);
  await c.query("ROLLBACK TO SAVEPOINT conflicting_label");
  assert.equal((await c.trx("dossier").where({ id: ids[0] }).first()).description, "First");
  const reduced = structuredClone(project);
  reduced.demandes.pop();
  await run(reduced);
  assert.equal(
    (await c.trx("edge_dossier__projet").where({ projet: first[0].projectId })).length,
    2,
  );
  await c.query("SAVEPOINT revoked_review");
  await c.trx("dossier_user_access").where({ dossier: ids[0], user_id: reviewer.id }).delete();
  await assert.rejects(() => run(), /reviewer grant was changed/u);
  await c.query("ROLLBACK TO SAVEPOINT revoked_review");
  const initialId = String(BigInt(sourceId) + 2n);
  const initialKey = `onagre-national:projet:${initialId}:initial-demande`;
  const initial = {
    formatVersion: 2,
    identity: {
      sourceInstance: "onagre-national",
      sourceTable: "projet",
      sourceId: initialId,
      key: `onagre-national:projet:${initialId}`,
    },
    proposal: { name: "Synthetic project without source demandes" },
    omittedDemandes: [],
    demandes: [
      {
        formatVersion: 1,
        identity: {
          sourceInstance: "onagre-national",
          sourceTable: "projet",
          sourceId: initialId,
          projetId: initialId,
          key: initialKey,
        },
        label: "Demande initiale — projet Onagre sans demande",
        source: {
          rows: {
            projet: [{ projetid: initialId, codeprojet: "2099-01-01x-00001" }],
            demandes: [],
          },
          relatedDemandes: [],
        },
        proposal: {
          dossier: {
            source: "onagre",
            depot_date: null,
            ddep_depot_date: null,
            onagre_demande_identifier: "",
          },
          records: [],
          speciesImpacts: [],
        },
      },
    ],
  };
  const createdInitial = (await run(initial))[0];
  const replayedInitial = (await run(initial))[0];
  assert.equal(createdInitial.dossierId, replayedInitial.dossierId);
  assert(replayedInitial.outcomes.every((item) => item.status === "unchanged"));
  const initialRow = await c.trx("dossier").where({ id: createdInitial.dossierId }).first();
  assert.equal(initialRow.onagre_demande_identifier, "");
  assert.equal(initialRow.ddep_depot_date, null);
  assert.equal(
    (await c.trx("evenement_phase_dossier").where({ dossier: createdInitial.dossierId })).length,
    0,
  );
  console.log(
    "Passed project checks: independent demandes, stable group and demande IDs, per-demande routing, silent notifications, no new-arrival markers, manual follows and unfollows, corrections, local labels and titles, explicit exclusions, rollback on conflicts, retained missing demandes and refused grant restoration. All writes rolled back.",
  );
} finally {
  await c.end();
}
