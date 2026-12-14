import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { initialize } from "../local-import/connection.mjs";
import { databaseTestClient, databaseTestsSkipped } from "../local-import/disposable.mjs";
import { loadRapprochement } from "./load.mjs";

let c;
const rows = async (sql, values) => (await c.query(sql, values)).rows;
const unique = String(Date.now());
const demande = (id, reference) => ({
  identity: { sourceTable: "demandes", sourceId: id, key: `onagre-national:demandes:${id}` },
  proposal: {
    dossier: {
      onagre_demande_identifier: reference,
      ddep_depot_date: "2015-02-01",
      departments: ["44"],
    },
  },
  source: { rows: { projet: [] } },
});
const project = (id, name, demandes) => ({
  project: { identity: { sourceId: id }, proposal: { name }, demandes },
});
async function* bundle(...projects) {
  yield* projects;
}

before(async () => {
  if (databaseTestsSkipped) return;
  c = await databaseTestClient();
  await c.begin();
  await initialize(c);
});
after(async () => c?.end());

test(
  "loads the refused projects and keeps the decisions on reload",
  { skip: databaseTestsSkipped },
  async () => {
    const reference = `2015-${unique}-044-001`;
    const [dossier] = await c
      .trx("dossier")
      .insert({
        name: `Parc éolien ${unique}`,
        demarche_number: 88444,
        source: "demarche_numerique",
        onagre_demande_identifier: reference,
        departments: JSON.stringify(["44"]),
        primary_department: "44",
      })
      .returning("id");
    const refused = project(`p${unique}`, `Parc éolien ${unique}`, [
      demande(`a${unique}`, reference),
      demande(`b${unique}`, `2015-${unique}-044-002`),
    ]);
    const unrelated = project(`q${unique}`, `Station d'épuration ${unique}`, [
      demande(`c${unique}`, `2016-${unique}-033-001`),
    ]);

    const sibling = demande(`d${unique}`, `2017-${unique}-022-001`);
    sibling.source.relatedDemandes = [{ id: `x${unique}`, code: reference }];
    const bySibling = project(`r${unique}`, `Carrière ${unique}`, [sibling]);

    const first = await loadRapprochement(c, bundle(refused, unrelated, bySibling));
    assert.deepEqual(first, {
      projets: 1,
      demandes: 2,
      nouvellesDemandes: 2,
      lieesParReference: 1,
      sansCandidatPropre: [`r${unique}`],
    });
    assert.deepEqual(
      await rows(
        `SELECT onagre_demande_id, statut, dossier_lie FROM onagre_rapprochement_demande
         WHERE onagre_projet_id = $1 ORDER BY onagre_demande_id`,
        [`p${unique}`],
      ),
      [
        { onagre_demande_id: `a${unique}`, statut: "liee", dossier_lie: dossier.id },
        { onagre_demande_id: `b${unique}`, statut: "a_examiner", dossier_lie: null },
      ],
    );
    const [candidat] = await rows(
      "SELECT dossier, raisons, onagre_demande_ids FROM onagre_rapprochement_candidat WHERE onagre_projet_id = $1",
      [`p${unique}`],
    );
    assert.equal(candidat.dossier, dossier.id);
    assert.ok(candidat.raisons.includes("demande_reference"));
    assert.deepEqual(candidat.onagre_demande_ids, [`a${unique}`]);

    assert.deepEqual(
      (
        await rows("SELECT infos FROM onagre_rapprochement_demande WHERE onagre_demande_id = $1", [
          `a${unique}`,
        ])
      )[0].infos.departements,
      ["44"],
    );

    await c.query(
      "UPDATE onagre_rapprochement_demande SET statut = 'pas_de_doublon', dossier_lie = NULL WHERE onagre_demande_id = $1",
      [`a${unique}`],
    );
    refused.project.demandes[0].proposal.dossier.description = "Nouvelle description";
    const second = await loadRapprochement(c, bundle(refused));
    assert.equal(second.nouvellesDemandes, 0);
    assert.deepEqual(
      await rows("SELECT statut FROM onagre_rapprochement_demande WHERE onagre_demande_id = $1", [
        `a${unique}`,
      ]),
      [{ statut: "pas_de_doublon" }],
    );
    assert.equal(
      (
        await rows("SELECT infos FROM onagre_rapprochement_demande WHERE onagre_demande_id = $1", [
          `a${unique}`,
        ])
      )[0].infos.description,
      "Nouvelle description",
    );
  },
);
