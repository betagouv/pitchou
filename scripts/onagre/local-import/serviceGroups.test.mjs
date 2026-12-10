import test from "node:test";
import assert from "node:assert/strict";
import { initialize } from "./connection.mjs";
import { databaseTestClient, databaseTestsSkipped } from "./disposable.mjs";
import { recalculateAssignments } from "../../../libs/server/src/dossierRouting.ts";
import {
  assignServiceGroups,
  byServiceGroupPriority,
  serviceGroupName,
  sourceService,
} from "./serviceGroups.mjs";

const services = [
  { servicesid: "25", nomservice: "DREAL Midi-Pyrénées" },
  { servicesid: "238", nomservice: "TAAF" },
  { servicesid: "127", nomservice: "DGALN" },
  { servicesid: "131", nomservice: "DDPP 22" },
  { servicesid: "19", nomservice: "DREAL Corse" },
];
const typesacteur = [
  { typesacteurid: "1", libtypesacteur: "Instructeur" },
  { typesacteurid: "2", libtypesacteur: "Administrateur national" },
];

function demande({ servicesid = "25", typesacteurid = "1", nomservice } = {}) {
  return {
    identity: { sourceTable: "demandes", sourceId: "10", projetId: "7" },
    source: {
      rows: {
        demandes: [{ demandesid: "10", acteursid: "5" }],
        acteurs: [{ acteursid: "5", servicesid, typesacteurid }],
        typesacteur,
        services: nomservice ? [{ servicesid, nomservice }] : services,
        projet: [{ projetid: "7", servicecoordinateurid: "19" }],
      },
    },
  };
}

test("the demande creator's service selects the validated group", () => {
  assert.deepEqual(serviceGroupName(demande()), {
    servicesid: "25",
    groupName: "DREAL Occitanie",
  });
});

test("initial demandes use the project coordinator service", () => {
  const sample = demande();
  sample.identity = { sourceTable: "projet", sourceId: "7", projetId: "7" };
  assert.deepEqual(serviceGroupName(sample), {
    servicesid: "19",
    groupName: "DREAL de Corse et DMLC",
  });
});

test("national administrators follow their service like any other creator", () => {
  assert.deepEqual(serviceGroupName(demande({ typesacteurid: "2" })), {
    servicesid: "25",
    groupName: "DREAL Occitanie",
  });
});

test("unmapped services and missing creators stay without a group", () => {
  assert.deepEqual(serviceGroupName(demande({ servicesid: "127" })), {
    reason: "unmapped_service",
    servicesid: "127",
  });
  const missing = demande();
  missing.source.rows.acteurs = [];
  assert.deepEqual(sourceService(missing), { reason: "missing_acteur" });
});

test("DDPP 22 and TAAF follow the updated correspondence", () => {
  assert.deepEqual(serviceGroupName(demande({ servicesid: "131" })), {
    servicesid: "131",
    groupName: "DDTM 22 - Côtes-d'Armor",
  });
  assert.deepEqual(serviceGroupName(demande({ servicesid: "238" })), {
    servicesid: "238",
    groupName: "TAAF",
  });
});

test("a renamed source service requires a mapping review", () => {
  assert.throws(() => serviceGroupName(demande({ nomservice: "DREAL Toulouse" })), /name changed/u);
});

test("an equal reception date falls back to the initial demande then the source ID", () => {
  const entry = (sourceTable, sourceId, date) => ({
    sample: {
      identity: { sourceTable, sourceId },
      proposal: { dossier: { ddep_depot_date: date } },
    },
  });
  const sorted = [
    entry("demandes", "30", "2020-01-01"),
    entry("demandes", "20", null),
    entry("demandes", "10", "2020-01-01"),
    entry("projet", "99", null),
  ].sort(byServiceGroupPriority);
  assert.deepEqual(
    sorted.map(({ sample }) => sample.identity.sourceId),
    ["99", "10", "30", "20"],
  );
});

test(
  "service groups are assigned once per project and never recreated after removal",
  { skip: databaseTestsSkipped },
  async () => {
    const c = await databaseTestClient();
    try {
      await c.begin();
      await initialize(c);
      // A disposable database has no instructor groups; the development one has the real ones.
      if (
        !(
          await c.query("SELECT 1 FROM groupe_instructeurs WHERE name='DREAL Occitanie' AND active")
        ).rowCount
      )
        await c.trx("groupe_instructeurs").insert({ name: "DREAL Occitanie" });
      const dossiers = await c
        .trx("dossier")
        .insert(
          ["A", "B", "C"].map((name) => ({ name: `Service group ${name}`, source: "onagre" })),
        )
        .returning("id");
      const [projet] = await c
        .trx("dossier_projet")
        .insert({ name: "Service group" })
        .returning("id");
      await c.trx("dossier_demande").insert(
        dossiers.slice(0, 2).map(({ id }, index) => ({
          dossier: id,
          projet: projet.id,
          label: `Demande ${index}`,
        })),
      );
      const [a, b, other] = dossiers.map(({ id }) => id);
      const entry = (dossierId, sourceId, date) => {
        const sample = demande();
        sample.identity = {
          ...sample.identity,
          sourceId,
          key: `onagre-national:demandes:${sourceId}`,
        };
        sample.source.rows.demandes = [{ demandesid: sourceId, acteursid: "5" }];
        sample.proposal = { dossier: { ddep_depot_date: date } };
        return { dossierId, sample };
      };
      const overrides = async (ids) =>
        (
          await c.query(
            "SELECT dossier FROM dossier_group_override WHERE dossier = ANY($1::integer[]) ORDER BY dossier",
            [ids],
          )
        ).rows.map((row) => row.dossier);
      const grouped = async (id) =>
        (await c.query("SELECT 1 FROM edge_groupe_instructeurs__dossier WHERE dossier=$1", [id]))
          .rowCount > 0;
      const entries = [entry(b, "990002", "2021-01-01"), entry(a, "990001", "2020-01-01")];

      const first = await assignServiceGroups(c, entries);
      assert.deepEqual(await overrides([a, b]), [a]);
      assert.ok((await grouped(a)) && (await grouped(b)));
      assert.deepEqual(
        first.map(({ dossierId, status }) => [dossierId, status]),
        [[a, "created"]],
      );
      assert.deepEqual(await assignServiceGroups(c, entries), []);

      await c.query("DELETE FROM dossier_group_override WHERE dossier=$1", [a]);
      await recalculateAssignments(c.trx, { dossiers: [a], silent: true });
      const replay = await assignServiceGroups(c, entries);
      assert.deepEqual(await overrides([a, b]), []);
      assert.deepEqual(
        replay.map(({ status, reason }) => [status, reason]),
        [
          ["without_group", "override_removed"],
          ["without_group", "override_removed"],
        ],
      );

      const group = (
        await c.query("SELECT id FROM groupe_instructeurs WHERE name='DREAL Occitanie' AND active")
      ).rows[0];
      await c.query(
        "INSERT INTO dossier_group_override (groupe_instructeurs, dossier, mode) VALUES ($1,$2,'exclude')",
        [group.id, other],
      );
      const excluded = await assignServiceGroups(c, [entry(other, "990003", "2020-01-01")]);
      assert.deepEqual(
        excluded.map(({ status, reason }) => [status, reason]),
        [["without_group", "existing_override"]],
      );
      await c.finish(false);
    } finally {
      await c.end();
    }
  },
);
