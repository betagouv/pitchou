import { after, before, beforeEach, afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { initialize } from "./connection.mjs";
import { databaseTestClient, databaseTestsSkipped } from "./disposable.mjs";
import { groupIdenticalImpacts, writeSpecies } from "./species.mjs";

const key = "onagre-national:demandes:1";
const sourceKey = (activity) => `onagre-national:descriptionsespeces:1:activites:${activity}`;
const impact = (activity, values = {}) => ({
  sourceKey: sourceKey(activity),
  values: {
    cd_ref: "2437",
    classification: "oiseau",
    impact_type: null,
    impact_methode: null,
    impact_moyen_de_poursuite: null,
    nombre_individus: null,
    nids: 2,
    oeufs: null,
    surface_habitat_detruit: null,
    ...values,
  },
});
const labels = { 1: "Transport", 2: "Capture", 3: "Transport", 4: "Destruction" };
const sample = (speciesImpacts) => ({
  identity: { key },
  proposal: { speciesImpacts },
  source: {
    rows: {
      activites: Object.entries(labels).map(([activitesid, libactivites]) => ({
        activitesid,
        libactivites,
      })),
    },
  },
});
// The first three describe the same impact; the last one has another quantity.
const impacts = [impact(1), impact(2), impact(3), impact(4, { nids: 3 })];

test("groups impacts with the same values, in source order", () => {
  assert.deepEqual(
    groupIdenticalImpacts([impact(1), impact(4, { nids: null }), impact(2)]).map((group) =>
      group.map((row) => row.sourceKey),
    ),
    [[sourceKey(1), sourceKey(2)], [sourceKey(4)]],
  );
});

const options = { skip: databaseTestsSkipped };
let c;
let dossierId;
before(async () => {
  if (!databaseTestsSkipped) c = await databaseTestClient();
});
after(() => c?.end());
beforeEach(async () => {
  if (!c) return;
  await c.begin();
  await initialize(c);
  dossierId = (await c.query("INSERT INTO dossier (source) VALUES ('onagre') RETURNING id")).rows[0]
    .id;
});
afterEach(() => c?.finish(false));

const stored = async () =>
  (
    await c.query(
      "SELECT id, nids, onagre_activity FROM impact_espece WHERE dossier=$1 ORDER BY id",
      [dossierId],
    )
  ).rows;
const statuses = (results) => results.map((row) => [row.sourceKey, row.status]);

test(
  "writes identical impacts once, with every activity, and replays unchanged",
  options,
  async () => {
    const created = await writeSpecies(c, sample(impacts), dossierId);
    assert.deepEqual(statuses(created), [
      [sourceKey(1), "created"],
      [sourceKey(2), "merged"],
      [sourceKey(3), "merged"],
      [sourceKey(4), "created"],
    ]);
    const rows = await stored();
    assert.deepEqual(
      rows.map(({ nids, onagre_activity }) => [nids, onagre_activity]),
      [
        [2, "Transport ; Capture"],
        [3, "Destruction"],
      ],
    );

    const replay = await writeSpecies(c, sample(impacts), dossierId);
    assert.deepEqual(
      replay.map((row) => row.status),
      ["unchanged", "merged", "merged", "unchanged"],
    );
    assert.deepEqual(await stored(), rows);
  },
);

test("completes the row kept by a duplicate cleanup, whichever it is", options, async () => {
  // What earlier imports wrote, one row and identity per activity, minus the deleted duplicates.
  const kept = (
    await c.query(
      `INSERT INTO impact_espece (dossier, cd_ref, classification, nids, onagre_activity)
       VALUES ($1, '2437', 'oiseau', 2, 'Capture') RETURNING id`,
      [dossierId],
    )
  ).rows[0].id;
  for (const [activity, target] of [
    [1, "-1"],
    [2, kept],
    [3, "-3"],
  ])
    await c.query("INSERT INTO onagre_import.identity VALUES ($1,$2,'impact_espece',$3,$4)", [
      key,
      sourceKey(activity),
      target,
      JSON.stringify({
        ...impact(activity).values,
        source_file: null,
        onagre_activity: labels[activity],
      }),
    ]);

  const results = await writeSpecies(c, sample(impacts.slice(0, 3)), dossierId);
  assert.deepEqual(statuses(results), [
    [sourceKey(2), "updated"],
    [sourceKey(1), "merged"],
    [sourceKey(3), "merged"],
  ]);
  assert.deepEqual(await stored(), [{ id: kept, nids: 2, onagre_activity: "Transport ; Capture" }]);
});

test("refuses several remaining rows for identical source impacts", options, async () => {
  // Both rows came from the same source impact; the second was then corrected in Pitchou.
  for (const [activity, nids] of [
    [1, 2],
    [2, 5],
  ]) {
    const { id } = (
      await c.query(
        `INSERT INTO impact_espece (dossier, cd_ref, classification, nids, onagre_activity)
         VALUES ($1, '2437', 'oiseau', $2, $3) RETURNING id`,
        [dossierId, nids, labels[activity]],
      )
    ).rows[0];
    await c.query("INSERT INTO onagre_import.identity VALUES ($1,$2,'impact_espece',$3,$4)", [
      key,
      sourceKey(activity),
      id,
      JSON.stringify({
        ...impact(activity).values,
        source_file: null,
        onagre_activity: labels[activity],
      }),
    ]);
  }
  const before = await stored();
  await assert.rejects(
    () => writeSpecies(c, sample(impacts.slice(0, 2)), dossierId),
    /Several rows exist for identical species impacts/u,
  );
  assert.deepEqual(await stored(), before);
});

test("never recreates a merged impact deleted in Pitchou", options, async () => {
  await writeSpecies(c, sample(impacts), dossierId);
  await c.query("DELETE FROM impact_espece WHERE dossier=$1 AND nids=2", [dossierId]);
  const replay = await writeSpecies(c, sample(impacts), dossierId);
  assert.deepEqual(
    replay.map((row) => row.status),
    ["deleted", "deleted", "deleted", "unchanged"],
  );
  assert.equal((await stored()).length, 1);
});
