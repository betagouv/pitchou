import assert from "node:assert/strict";
import { importSamples } from "./run.mjs";
import { projectForSample } from "./fixtures.mjs";
import { getReviewer } from "./routing.mjs";
import { validateSpeciesReferences } from "./species.mjs";
import { uploadLocalFiles } from "./files.mjs";
import { openVerification } from "./disposable.mjs";
const {
  client: c,
  email,
  disposable,
} = await openVerification(process.argv.slice(2), "species-verifier@example.test");
try {
  const reviewer = await getReviewer(c, email);
  // Migrations seed the impact references but not the protected species list.
  if (disposable)
    await c.query(
      `INSERT INTO espece_protegee_reference (cd_ref, classification, noms_scientifiques, noms_vernaculaires, cd_type_statuts)
       VALUES ('999999001', 'faune non-oiseau', ARRAY['Species syntheticus'], ARRAY['Espèce synthétique'], ARRAY['PN'])`,
    );
  const sourceId = String(Date.now()),
    key = `onagre-national:demandes:${sourceId}`;
  const species = (
    await c.query(
      "SELECT * FROM espece_protegee WHERE classification='faune non-oiseau' ORDER BY cd_ref LIMIT 1",
    )
  ).rows[0];
  const type = (
    await c.query(
      "SELECT * FROM impact_type WHERE classification='faune non-oiseau' AND critere_moyen_de_poursuite AND critere_nombre_individus ORDER BY identifiant_pitchou LIMIT 1",
    )
  ).rows[0];
  const pursuit = (
    await c.query(
      "SELECT * FROM impact_moyen_de_poursuite WHERE classification='faune non-oiseau' AND libelle_pitchou='Véhicules à moteur en mouvement'",
    )
  ).rows[0];
  const sample = {
    formatVersion: 1,
    identity: {
      sourceInstance: "onagre-national",
      sourceTable: "demandes",
      sourceId,
      projetId: sourceId,
      key,
    },
    proposal: {
      dossier: {
        source: "onagre",
        onagre_demande_identifier: `synthetic-species-${sourceId}`,
        name: "Synthetic species import",
        depot_date: null,
      },
      speciesImpacts: [
        {
          sourceKey: `onagre-national:descriptionsespeces:${sourceId}:activites:1`,
          values: {
            cd_ref: species.cd_ref,
            classification: species.classification,
            impact_type: null,
            impact_methode: null,
            impact_moyen_de_poursuite: null,
            nombre_individus: null,
            nids: null,
            oeufs: null,
            surface_habitat_detruit: null,
          },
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
  const run = async (s = sample) =>
    (await importSamples(c, [projectForSample(s)], reviewer.email))[0];
  const initial = await run();
  const replay = await run();
  assert(replay.outcomes.every((row) => row.status === "unchanged"));
  assert.deepEqual(
    initial.outcomes.map((row) => row.targetId),
    replay.outcomes.map((row) => row.targetId),
  );
  assert(!initial.outcomes.some((row) => row.table === "file"));
  const stored = (
    await c.query(
      "SELECT d.especes_impactees, i.source_file FROM dossier d JOIN impact_espece i ON i.dossier=d.id WHERE d.id=$1",
      [initial.dossierId],
    )
  ).rows;
  assert.deepEqual(stored, [{ especes_impactees: null, source_file: null }]);
  const invalidUnknown = structuredClone(sample.proposal.speciesImpacts);
  invalidUnknown[0].values.impact_moyen_de_poursuite = pursuit.code;
  await assert.rejects(() => validateSpeciesReferences(c, invalidUnknown), /not applicable/u);
  const invalidType = structuredClone(sample.proposal.speciesImpacts);
  invalidType[0].values.impact_type = "unknown-reference";
  await assert.rejects(() => validateSpeciesReferences(c, invalidType), /reference no longer/u);
  sample.proposal.speciesImpacts[0].values.impact_type = type.identifiant_pitchou;
  sample.proposal.speciesImpacts[0].values.impact_moyen_de_poursuite = pursuit.code;
  sample.proposal.speciesImpacts[0].values.nombre_individus = "11-100";
  const changed = await run();
  assert.equal(changed.outcomes.find((row) => row.table === "impact_espece").status, "updated");
  assert.equal(
    changed.outcomes.find((row) => row.table === "impact_espece").targetId,
    initial.outcomes.find((row) => row.table === "impact_espece").targetId,
  );
  assert((await run()).outcomes.every((row) => row.status === "unchanged"));
  const rejected = async (fn, pattern) => {
    await c.query("SAVEPOINT rejected");
    await assert.rejects(fn, pattern);
    await c.query("ROLLBACK TO SAVEPOINT rejected");
  };
  await rejected(async () => {
    const empty = structuredClone(sample);
    empty.proposal.speciesImpacts = [];
    await run(empty);
  }, /removal requires/u);
  await rejected(async () => {
    await c.query("UPDATE impact_espece SET nombre_individus='999' WHERE dossier=$1", [
      initial.dossierId,
    ]);
    await run();
  }, /edited locally/u);
  await rejected(async () => {
    await c.query("INSERT INTO impact_espece (dossier,cd_ref,classification) VALUES ($1,$2,$3)", [
      initial.dossierId,
      species.cd_ref,
      species.classification,
    ]);
    await run();
  }, /Unowned species/u);
  // A species file uploaded in Pitchou replaces every impact: the local list wins, and replay
  // reports the imported impacts as deleted without recreating them, even after source changes.
  await c.query("SAVEPOINT replaced_species");
  await c.query("DELETE FROM impact_espece WHERE dossier=$1", [initial.dossierId]);
  await c.query("INSERT INTO impact_espece (dossier,cd_ref,classification) VALUES ($1,$2,$3)", [
    initial.dossierId,
    species.cd_ref,
    species.classification,
  ]);
  const amended = structuredClone(sample);
  amended.proposal.speciesImpacts[0].values.nombre_individus = "1-10";
  const afterUpload = await run(amended);
  assert.deepEqual(
    afterUpload.outcomes.filter((row) => row.table === "impact_espece").map((row) => row.status),
    ["deleted"],
  );
  assert.deepEqual(afterUpload.retainedRemovedRecords, []);
  assert.deepEqual(
    (
      await c.query("SELECT nombre_individus FROM impact_espece WHERE dossier=$1", [
        initial.dossierId,
      ])
    ).rows,
    [{ nombre_individus: null }],
  );
  await c.query("ROLLBACK TO SAVEPOINT replaced_species");
  await rejected(async () => {
    const wrong = structuredClone(sample);
    wrong.proposal.speciesImpacts[0].values.classification = "oiseau";
    await run(wrong);
  }, /reference no longer/u);
  await verifyLegacyWorkbookDetached(c, run, rejected, initial.dossierId, key);
  await assert.rejects(
    () =>
      uploadLocalFiles([{ result: { targetId: "unused" }, body: Buffer.from("") }], {
        AWS_ENDPOINT_URL_S3: "https://example.com",
        S3_BUCKET: "pitchou-dev",
      }),
    /only be uploaded to local/u,
  );
  console.log(
    "Passed species checks: stable IDs, no species file, update without duplicates, rejection of removed/unowned/edited impacts, reference checks, detachment of a previously generated workbook unless edited, local storage guard. All database writes rolled back; no storage writes.",
  );
} finally {
  await c.end();
}

// A replay detaches the workbook an earlier import generated, on the dossier and its impacts.
// A pointer changed locally since that import raises a conflict instead.
async function verifyLegacyWorkbookDetached(c, run, rejected, dossierId, key) {
  const insertFile = async (name) =>
    (
      await c.query(
        "INSERT INTO file (name, media_type, size) VALUES ($1, 'application/octet-stream', 1) RETURNING id",
        [name],
      )
    ).rows[0];
  const file = await insertFile("especes-onagre-genere.xlsx");
  await c.query("UPDATE dossier SET especes_impactees=$2 WHERE id=$1", [dossierId, file.id]);
  await c.query("UPDATE impact_espece SET source_file=$2 WHERE dossier=$1", [dossierId, file.id]);
  await c.query(
    `UPDATE onagre_import.identity SET last_fields = last_fields || jsonb_build_object(
      CASE WHEN table_name='dossier' THEN 'especes_impactees' ELSE 'source_file' END, $2::text)
    WHERE dossier_key=$1 AND table_name IN ('dossier','impact_espece')`,
    [key, file.id],
  );
  await rejected(async () => {
    const edited = await insertFile("especes-modifie.xlsx");
    await c.query("UPDATE dossier SET especes_impactees=$2 WHERE id=$1", [dossierId, edited.id]);
    await run();
  }, /Conflict for .*especes_impactees/u);
  await run();
  const detached = (
    await c.query(
      "SELECT d.especes_impactees, i.source_file FROM dossier d JOIN impact_espece i ON i.dossier=d.id WHERE d.id=$1",
      [dossierId],
    )
  ).rows;
  assert.deepEqual(detached, [{ especes_impactees: null, source_file: null }]);
  assert((await run()).outcomes.every((row) => row.status === "unchanged"));
}
