import test from "node:test";
import assert from "node:assert/strict";
import { initialize } from "./connection.mjs";
import { databaseTestClient, databaseTestsSkipped } from "./disposable.mjs";
import { writeRecord } from "./writer.mjs";
import { creatorRecords, moveImportedComment, relatedRecordTarget } from "./notes.mjs";

const speciesRecord = (content = "Onagre · Précisions sur les espèces et impacts\n\nA") => ({
  table: "commentaire",
  sourceKey: "onagre-national:demandes:990001:species-review",
  values: { content },
});

test("species precisions go to the admin notes, other comments stay comments", () => {
  assert.deepEqual(relatedRecordTarget(speciesRecord("Text")), {
    table: "onagre_dossier_note",
    values: {
      kind: "species_precision",
      source_key: "onagre-national:demandes:990001:species-review",
      content: "Text",
    },
  });
  const comment = {
    table: "commentaire",
    sourceKey: "onagre-national:demandes:990001:cmtdemande",
    values: { content: "Commentaire" },
  };
  assert.deepEqual(relatedRecordTarget(comment), { table: "commentaire", values: comment.values });
  const decision = { table: "decision_administrative", sourceKey: "x", values: { number: "1" } };
  assert.deepEqual(relatedRecordTarget(decision), {
    table: "decision_administrative",
    values: decision.values,
  });
});

const creatorSample = (acteur = {}) => ({
  identity: { sourceTable: "demandes", sourceId: "10", key: "onagre-national:demandes:10" },
  source: {
    rows: {
      demandes: [{ demandesid: "10", acteursid: "5" }],
      acteurs: [
        {
          acteursid: "5",
          nom: "DUPONT Marie",
          mail: "marie.dupont@example.org",
          mailcontact: "Marie.Dupont@example.org ",
          servicesid: "1018",
          typesacteurid: "2",
          ...acteur,
        },
      ],
      services: [{ servicesid: "1018", nomservice: "DREAL Occitanie" }],
      typesacteur: [{ typesacteurid: "2", libtypesacteur: "Administrateur local" }],
    },
  },
});

test("the demande creator becomes an admin note, without an instructors' comment", () => {
  const content = [
    "Onagre · Créateur de la demande",
    "",
    "Nom : DUPONT Marie",
    "Email : marie.dupont@example.org",
    "Service : DREAL Occitanie",
    "Type d’acteur : Administrateur local",
  ].join("\n");
  assert.deepEqual(creatorRecords(creatorSample()), [
    {
      table: "onagre_dossier_note",
      sourceKey: "onagre-national:demandes:10:creator",
      values: {
        kind: "demande_creator",
        source_key: "onagre-national:demandes:10:creator",
        content,
      },
    },
  ]);
});

test("contact emails show only when they differ; unknown references are left out", () => {
  const content = (acteur) => creatorRecords(creatorSample(acteur))[0].values.content;
  assert.equal(
    content({
      nom: "### DUPONT Marie - Ne pas utiliser",
      mailcontact: "dreal-oc@example.org",
      mailcontactinterim: "interim-oc@example.org",
      servicesid: "9999",
      typesacteurid: null,
    }),
    [
      "Onagre · Créateur de la demande",
      "",
      "Nom : ### DUPONT Marie - Ne pas utiliser",
      "Email : marie.dupont@example.org",
      "Email de contact : dreal-oc@example.org",
      "Email de contact intérim : interim-oc@example.org",
    ].join("\n"),
  );
  const withInterim = (mailcontactinterim) =>
    content({ mailcontact: "dreal-oc@example.org", mailcontactinterim, servicesid: null });
  assert.doesNotMatch(withInterim("MARIE.DUPONT@example.org"), /intérim/u);
  assert.doesNotMatch(withInterim(" Dreal-OC@example.org"), /intérim/u);
});

test("initial demandes and demandes without a known creator get no note", () => {
  const initial = creatorSample();
  initial.identity.sourceTable = "projet";
  assert.deepEqual(creatorRecords(initial), []);
  const missing = creatorSample();
  missing.source.rows.acteurs = [];
  assert.deepEqual(creatorRecords(missing), []);
  assert.deepEqual(
    creatorRecords(
      creatorSample({
        nom: " ",
        mail: null,
        mailcontact: null,
        servicesid: null,
        typesacteurid: null,
      }),
    ),
    [],
  );
});

test(
  "an imported species comment moves to the admin notes and is never duplicated",
  { skip: databaseTestsSkipped },
  async () => {
    const c = await databaseTestClient();
    try {
      await c.begin();
      await initialize(c);
      const [dossier] = await c
        .trx("dossier")
        .insert({ name: "Notes", source: "onagre" })
        .returning("id");
      const key = "onagre-national:demandes:990001";
      const record = speciesRecord();
      const created = await writeRecord(c, key, record.sourceKey, "commentaire", record.values, {
        dossier: dossier.id,
      });
      const createdAt = (
        await c.query("SELECT created_at FROM commentaire WHERE id=$1", [created.targetId])
      ).rows[0].created_at;

      assert.equal(await moveImportedComment(c, key, record), "moved");
      assert.equal(await moveImportedComment(c, key, record), null);
      assert.equal(
        (await c.query("SELECT 1 FROM commentaire WHERE dossier=$1", [dossier.id])).rowCount,
        0,
      );
      const notes = (
        await c.query(
          "SELECT kind, content, created_at FROM onagre_dossier_note WHERE dossier=$1",
          [dossier.id],
        )
      ).rows;
      assert.deepEqual(notes, [
        { kind: "species_precision", content: record.values.content, created_at: createdAt },
      ]);
      const target = relatedRecordTarget(record);
      const replay = await writeRecord(c, key, record.sourceKey, target.table, target.values, {
        dossier: dossier.id,
      });
      assert.equal(replay.status, "unchanged");

      const edited = speciesRecord("Edited");
      edited.sourceKey = "onagre-national:demandes:990002:species-review";
      const second = await writeRecord(
        c,
        key,
        edited.sourceKey,
        "commentaire",
        { content: "A" },
        {
          dossier: dossier.id,
        },
      );
      await c.query("UPDATE commentaire SET content='Changed locally' WHERE id=$1", [
        second.targetId,
      ]);
      await assert.rejects(() => moveImportedComment(c, key, edited), /was edited/u);

      // A comment deleted locally stays deleted: no admin note replaces it.
      const removed = speciesRecord("Removed");
      removed.sourceKey = "onagre-national:demandes:990003:species-review";
      const third = await writeRecord(c, key, removed.sourceKey, "commentaire", removed.values, {
        dossier: dossier.id,
      });
      await c.query("DELETE FROM commentaire WHERE id=$1", [third.targetId]);
      assert.equal(await moveImportedComment(c, key, removed), "deleted");
      assert.equal(
        (
          await c.query("SELECT 1 FROM onagre_dossier_note WHERE source_key=$1", [
            removed.sourceKey,
          ])
        ).rowCount,
        0,
      );
      await c.finish(false);
    } finally {
      await c.end();
    }
  },
);
