import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { savePorteursDeProjet } from "../../../libs/server/src/database/porteur_de_projet.ts";
import { initialize } from "./connection.mjs";
import { databaseTestClient, databaseTestsSkipped } from "./disposable.mjs";
import { porteurProposal } from "./actors.mjs";
import { importSamples } from "./run.mjs";

const guide = await readFile(new URL("../IMPORT-REFERENCE.md", import.meta.url), "utf8");
const literal = (value) => `'${String(value).replaceAll("'", "''")}'`;

/**
 * The SQL of a recipe of IMPORT-REFERENCE.md, as an operator runs it in psql: its variables bound,
 * its `\gset` turned into a plain query whose rows the test reads, and its transaction left to
 * the test, which rolls everything back.
 */
function recipe(name, variables) {
  const block = guide.match(
    new RegExp(`<!-- recipe: ${name} -->\\s*\`\`\`sql\\n([\\s\\S]*?)\`\`\``, "u"),
  )?.[1];
  assert(block, `Missing recipe ${name}`);
  return block
    .split("\n")
    .filter((line) => !/^(?:\\set |BEGIN;|COMMIT;)/u.test(line))
    .join("\n")
    .replace(/ \\gset$/mu, ";")
    .replaceAll(/:'(\w+)'/gu, (_, variable) => {
      assert(Object.hasOwn(variables, variable), `Unbound :'${variable}' in ${name}`);
      return literal(variables[variable]);
    })
    .replace("$json$<printed porteur>$json$", () => `$json$${variables.json}$json$`);
}

let c;
let sequence = 0;
const sourceId = () => String(Date.now() * 100 + sequence++);
const rows = async (sql, values) => (await c.query(sql, values)).rows;

/** A one-demande project; `proposal` completes the demande's proposal. */
function project(proposal = {}, id = sourceId()) {
  return {
    formatVersion: 2,
    identity: {
      sourceInstance: "onagre-national",
      sourceTable: "projet",
      sourceId: id,
      key: `onagre-national:projet:${id}`,
    },
    proposal: { name: `Recipe project ${id}` },
    demandes: [demande(id, id, proposal)],
  };
}
function demande(id, projetId, proposal = {}) {
  return {
    formatVersion: 1,
    identity: {
      sourceInstance: "onagre-national",
      sourceTable: "demandes",
      sourceId: id,
      projetId,
      key: `onagre-national:demandes:${id}`,
    },
    label: `2099-recipe-${id}`,
    proposal: {
      dossier: {
        source: "onagre",
        onagre_demande_identifier: `2099-recipe-${id}`,
        depot_date: null,
        departments: ["75"],
      },
      records: [],
      ...proposal,
    },
    issues: [],
    source: {
      rows: {
        projet: [
          { projetid: projetId, datereceptionprojet: null, codeprojet: "2099-01-01x-00001" },
        ],
      },
    },
  };
}
const keyOf = (value) => value.demandes[0].identity.key;
const replay = async (...projects) => importSamples(c, projects);
/** A replay that fails is rolled back, as its batch would be. */
async function refused(pattern, ...projects) {
  await c.query("SAVEPOINT refused");
  await assert.rejects(() => replay(...projects), pattern);
  await c.query("ROLLBACK TO SAVEPOINT refused");
}
const outcome = (results, table) => results[0].outcomes.find((item) => item.table === table);

describe("the conflict recipes of IMPORT-REFERENCE.md", { skip: databaseTestsSkipped }, () => {
  before(async () => {
    c = await databaseTestClient();
    await c.begin();
    await initialize(c);
  });
  after(async () => {
    await c.finish(false);
    await c.end();
  });

  test("a field changed on both sides: the source wins", async () => {
    const value = project();
    const key = keyOf(value);
    const records = value.demandes[0].proposal.records;
    records.push(
      {
        table: "decision_administrative",
        sourceKey: `${key}:decision`,
        values: { type: "Arrêté dérogation", signature_date: "2020-03-01" },
      },
      {
        table: "prescription",
        sourceKey: `${key}:prescription`,
        parentSourceKey: `${key}:decision`,
        values: { description: "Imported", due_date: null, article_number: null },
      },
    );
    const prescription = outcome(await replay(value), "prescription").targetId;
    await c.query("UPDATE prescription SET description='Pitchou' WHERE id=$1", [prescription]);
    records[1].values.description = "Source";
    await refused(/Conflict for .*:prescription: description/u, value);
    await c.query(recipe("field-source-wins", { demande: key, record: `${key}:prescription` }));
    assert.deepEqual(outcome(await replay(value), "prescription").updated, ["description"]);
    assert.deepEqual(
      await rows("SELECT description FROM prescription WHERE id=$1", [prescription]),
      [{ description: "Source" }],
    );
  });

  describe("species impacts", () => {
    let impact;
    before(async () => {
      // Migrations seed the impact references but not the protected species list.
      if (process.env.RUN_ONAGRE_DATABASE_TESTS === "disposable")
        await c.query(
          `INSERT INTO espece_protegee_reference (cd_ref, classification, noms_scientifiques, noms_vernaculaires, cd_type_statuts)
           VALUES ('999999001', 'faune non-oiseau', ARRAY['Species syntheticus'], ARRAY['Espèce synthétique'], ARRAY['PN'])`,
        );
      const [species] = await rows(
        "SELECT cd_ref, classification FROM espece_protegee WHERE classification='faune non-oiseau' ORDER BY cd_ref LIMIT 1",
      );
      impact = (sourceKey) => ({
        sourceKey,
        values: {
          ...species,
          impact_type: null,
          impact_methode: null,
          impact_moyen_de_poursuite: null,
          nombre_individus: null,
          nids: null,
          oeufs: null,
          surface_habitat_detruit: null,
        },
      });
    });

    test("a species impact removed from the source", async () => {
      const description = `onagre-national:descriptionsespeces:${sourceId()}:activites`;
      const value = project({ speciesImpacts: [impact(`${description}:unspecified`)] });
      const key = keyOf(value);
      const { dossierId } = (await replay(value))[0];
      // The description is now linked to its activity.
      value.demandes[0].proposal.speciesImpacts = [impact(`${description}:1`)];
      await refused(
        new RegExp(
          `Species impact removal requires explicit reconciliation: ${description}:unspecified$`,
          "u",
        ),
        value,
      );
      assert.deepEqual(
        await rows(recipe("impact-demande", { impact: `${description}:unspecified` })),
        [{ demande: key }],
      );
      await c.query(
        recipe("species-removal", { demande: key, impact: `${description}:unspecified` }),
      );
      assert.equal(outcome(await replay(value), "impact_espece").status, "created");
      const impacts = await rows(
        `SELECT l.source_key FROM impact_espece t
         JOIN onagre_import.identity l ON l.table_name='impact_espece' AND l.target_id=t.id::text
         WHERE t.dossier=$1`,
        [dossierId],
      );
      assert.deepEqual(impacts, [{ source_key: `${description}:1` }]);
      assert.equal(
        (await rows("SELECT count(*)::int FROM impact_espece WHERE dossier=$1", [dossierId]))[0]
          .count,
        1,
      );
    });

    test("unowned species impacts: the local list wins", async () => {
      const sourceKey = `onagre-national:descriptionsespeces:${sourceId()}:activites:1`;
      const value = project({ speciesImpacts: [impact(sourceKey)] });
      const key = keyOf(value);
      const { dossierId } = (await replay(value))[0];
      const { cd_ref, classification } = impact(sourceKey).values;
      await c.query(
        "INSERT INTO impact_espece (dossier, cd_ref, classification, nids) VALUES ($1,$2,$3,1)",
        [dossierId, cd_ref, classification],
      );
      await refused(/Unowned species impacts exist/u, value);
      await c.query(recipe("species-local-list", { demande: key }));
      assert.equal(outcome(await replay(value), "impact_espece").status, "deleted");
      assert.equal(
        (await rows("SELECT count(*)::int FROM impact_espece WHERE dossier=$1", [dossierId]))[0]
          .count,
        1,
      );
    });
  });

  describe("a porteur changed on both sides", () => {
    const organisation = (name) => ({
      type: "organisation",
      values: {
        name,
        address: null,
        siren: null,
        verification_status: null,
        source: null,
        source_reference: null,
        verification_evidence: null,
      },
    });
    const company = (siret) => ({
      type: "personne_morale",
      siret,
      values: {
        legal_name: `Company ${siret}`,
        address: null,
        postal_code: null,
        insee_code: null,
      },
      verification: { status: "verified", reason: "Synthetic", sources: ["https://example.test"] },
    });
    const siret = () => sourceId().slice(-14).padStart(14, "1");
    const porteurOf = async (dossierId) =>
      (
        await rows(
          `SELECT p.personne_morale AS siret, s.name FROM dossier d
           JOIN porteur_de_projet p ON p.id=d.porteur_de_projet
           LEFT JOIN personne_morale_sans_siret s ON s.id=p.personne_morale_sans_siret
           WHERE d.id=$1`,
          [dossierId],
        )
      )[0];
    /** Imports a porteur, replaces it in the admin, then changes the source porteur. */
    async function conflicting({
      imported = organisation("Imported organisation"),
      replacement,
      source = company(siret()),
    }) {
      const value = project({ porteur: imported });
      const { dossierId } = (await replay(value))[0];
      await savePorteursDeProjet(new Map([[dossierId, replacement]]), c.trx);
      value.demandes[0].proposal.porteur = source;
      await refused(/Porteur edited locally/u, value);
      const changed = await rows(recipe("porteur-changed", {}));
      assert(changed.some((row) => row.dossier_key === keyOf(value) && row.dossier === dossierId));
      return { value, key: keyOf(value), dossierId };
    }

    test("the dossiers sharing an enterprise", async () => {
      const shared = company(siret());
      const { dossierId } = (await replay(project({ porteur: shared })))[0];
      // A dossier may still name its enterprise only in the former column.
      const [{ id: other }] = await rows(
        "INSERT INTO dossier (source, demandeur_personne_morale) VALUES ('pitchou', $1) RETURNING id",
        [shared.siret],
      );
      assert.deepEqual(await rows(recipe("entreprise-dossiers", { siret: shared.siret })), [
        { id: dossierId, source: "onagre" },
        { id: other, source: "pitchou" },
      ]);
    });

    test("Pitchou wins", async () => {
      const adminSiret = siret();
      const { value, key, dossierId } = await conflicting({
        replacement: { type: "entreprise", siret: adminSiret },
      });
      const json = JSON.stringify(porteurProposal(value.demandes[0]));
      await c.query(recipe("porteur-pitchou-wins", { demande: key, json }));
      for (let run = 0; run < 2; run++)
        assert.deepEqual(outcome(await replay(value), "dossier_porteur").preserved, [
          "porteur_de_projet",
        ]);
      assert.deepEqual(await porteurOf(dossierId), { siret: adminSiret, name: null });
    });

    test("the source wins over a SIRET set in the admin", async () => {
      const source = company(siret());
      const { value, key, dossierId } = await conflicting({
        replacement: { type: "entreprise", siret: siret() },
        source,
      });
      await c.query(recipe("porteur-source-wins", { demande: key }));
      assert.equal(outcome(await replay(value), "dossier_porteur").status, "updated");
      assert.deepEqual(await porteurOf(dossierId), { siret: source.siret, name: null });
      assert.equal(outcome(await replay(value), "dossier_porteur").status, "unchanged");
    });

    test("the source wins over an organisation set in the admin", async () => {
      // The admin turns an imported SIRET into an organisation: the recipe adopts it.
      const { value, key, dossierId } = await conflicting({
        imported: company(siret()),
        replacement: {
          type: "personne_morale_sans_siret",
          name: "Admin organisation",
          address: null,
          siren: null,
        },
        source: organisation("Source organisation"),
      });
      await c.query(recipe("porteur-source-wins", { demande: key }));
      const results = await replay(value);
      assert.deepEqual(outcome(results, "personne_morale_sans_siret").updated, ["name"]);
      assert.deepEqual(await porteurOf(dossierId), { siret: null, name: "Source organisation" });
      // A later SIRET replaces the adopted organisation, which the database then deletes.
      const later = company(siret());
      value.demandes[0].proposal.porteur = later;
      assert.equal(outcome(await replay(value), "dossier_porteur").status, "updated");
      assert.deepEqual(await porteurOf(dossierId), { siret: later.siret, name: null });
      assert.equal(outcome(await replay(value), "dossier_porteur").status, "unchanged");
    });
  });

  describe("a reassigned contact", () => {
    const person = {
      first_names: "Camille",
      last_name: "Exemple",
      email: null,
      address: null,
      phone: null,
      role: null,
    };
    async function reassigned() {
      const id = sourceId();
      const contact = `onagre-national:demandes:${id}:applicant`;
      const value = project({ contacts: [{ sourceKey: contact, values: person }] }, id);
      const results = await replay(value);
      const actor = outcome(results, "dossier_acteur").targetId;
      const imported = outcome(results, "personne_physique").targetId;
      const [{ id: other }] = await rows(
        "INSERT INTO personne_physique (last_name) VALUES ('Autre') RETURNING id",
      );
      await c.query("UPDATE dossier_acteur SET personne_physique=$2 WHERE id=$1", [actor, other]);
      await refused(/Imported contact was reassigned/u, value);
      const links = () =>
        rows(
          "SELECT id::text, personne_physique, involvement FROM dossier_acteur WHERE dossier=$1",
          [results[0].dossierId],
        );
      return { value, key: keyOf(value), contact, actor, imported, other, links };
    }

    test("Pitchou wins", async () => {
      const { value, key, contact, actor, other, links } = await reassigned();
      await c.query(recipe("contact-pitchou-wins", { demande: key, contact }));
      for (let run = 0; run < 2; run++)
        assert.deepEqual(
          (await replay(value))[0].outcomes
            .filter((item) => item.status === "deleted")
            .map((item) => item.sourceKey),
          [`${contact}:person`, `${contact}:contact`],
        );
      const [link] = await links();
      assert.notEqual(link.id, actor);
      assert.deepEqual(await links(), [
        { id: link.id, personne_physique: other, involvement: "personne_contact" },
      ]);
    });

    test("the source wins", async () => {
      const { value, key, contact, actor, imported, other, links } = await reassigned();
      assert.deepEqual(
        (await rows(recipe("contact-source-preview", { demande: key, contact }))).map(
          ({ id, personne_physique }) => ({ id: String(id), personne_physique }),
        ),
        [{ id: actor, personne_physique: other }],
      );
      await c.query(
        recipe("contact-source-wins", { demande: key, contact, involvement: "personne_contact" }),
      );
      assert(
        (await replay(value))[0].outcomes.every((item) => item.status === "unchanged"),
        "replayed unchanged",
      );
      assert.deepEqual(await links(), [
        { id: actor, personne_physique: Number(imported), involvement: "personne_contact" },
      ]);
    });
  });

  test("a deleted dossier: its demande leaves the project file", async () => {
    const value = project();
    const second = demande(sourceId(), value.identity.sourceId);
    value.demandes.push(second);
    const [kept, removed] = await replay(value);
    await c.query("DELETE FROM dossier WHERE id=$1", [removed.dossierId]);
    await refused(new RegExp(`Imported record was deleted: ${second.identity.key}\\.`, "u"), value);
    value.demandes = value.demandes.filter((item) => item !== second);
    const results = await replay(value);
    assert.deepEqual(
      results.map((item) => item.dossierId),
      [kept.dossierId],
    );
    assert.deepEqual(
      await rows("SELECT id FROM dossier WHERE onagre_demande_identifier=$1", [
        second.proposal.dossier.onagre_demande_identifier,
      ]),
      [],
    );
  });
});
