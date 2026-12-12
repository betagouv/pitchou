import { writeRecord } from "./writer.mjs";
const fields = [
  "cd_ref",
  "classification",
  "impact_type",
  "impact_methode",
  "impact_moyen_de_poursuite",
  "nombre_individus",
  "nids",
  "oeufs",
  "surface_habitat_detruit",
];
export function validateSpecies(impacts) {
  if (!Array.isArray(impacts)) throw new Error("Expected species impacts array");
  const keys = new Set();
  for (const impact of impacts) {
    if (
      !/^onagre-national:descriptionsespeces:\d+:activites:(?:\d+|unspecified)$/u.test(
        impact.sourceKey,
      ) ||
      keys.has(impact.sourceKey)
    )
      throw new Error("Invalid or duplicate species identity");
    keys.add(impact.sourceKey);
    if (
      !impact.values ||
      Object.keys(impact.values).length !== fields.length ||
      fields.some((key) => !Object.hasOwn(impact.values, key))
    )
      throw new Error("Invalid species fields");
    const v = impact.values;
    if (
      !/^\d+$/u.test(v.cd_ref) ||
      !["oiseau", "faune non-oiseau", "flore"].includes(v.classification) ||
      (v.impact_type !== null && typeof v.impact_type !== "string")
    )
      throw new Error("Invalid species reference");
    for (const key of fields.slice(3))
      if (v[key] !== null) {
        if (
          ["nids", "oeufs", "surface_habitat_detruit"].includes(key)
            ? !Number.isSafeInteger(v[key]) || v[key] < 0
            : typeof v[key] !== "string"
        )
          throw new Error("Invalid species value");
      }
  }
}
/** Checks every proposed impact against the local species and impact references. */
export async function validateSpeciesReferences(client, impacts) {
  const species = (
    await client.query("SELECT * FROM espece_protegee WHERE cd_ref = ANY($1::text[])", [
      impacts.map((row) => row.values.cd_ref),
    ])
  ).rows;
  const types = (await client.query("SELECT * FROM impact_type")).rows;
  const methods = (await client.query("SELECT * FROM impact_methode")).rows;
  const pursuits = (await client.query("SELECT * FROM impact_moyen_de_poursuite")).rows;
  for (const { values } of impacts) checkImpact(values, { species, types, methods, pursuits });
}
export async function writeSpecies(client, sample, dossierId) {
  const impacts = sample.proposal.speciesImpacts;
  const activityLabels = new Map(
    (sample.source?.rows?.activites ?? []).map((row) => [
      String(row.activitesid),
      row.libactivites,
    ]),
  );
  const existing = (
    await client.query(
      `SELECT l.source_key, l.target_id, i.id IS NOT NULL AS live FROM onagre_import.identity l
       LEFT JOIN impact_espece i ON i.id::text=l.target_id
       WHERE l.dossier_key=$1 AND l.table_name='impact_espece'`,
      [sample.identity.key],
    )
  ).rows;
  // A species file uploaded in Pitchou replaces every impact: the local list then wins, and the
  // imported impacts stay deleted. Removed source impacts are listed as retained removals.
  if (existing.length > 0 && !existing.some((row) => row.live))
    return impacts.map((row) => ({
      sourceKey: row.sourceKey,
      table: "impact_espece",
      targetId: existing.find((entry) => entry.source_key === row.sourceKey)?.target_id ?? null,
      status: "deleted",
      preserved: [],
    }));
  const keys = new Set(impacts.map((row) => row.sourceKey));
  const removed = existing.filter((row) => !keys.has(row.source_key));
  if (removed.length > 0)
    throw new Error(
      `Species impact removal requires explicit reconciliation: ${removed.map((row) => row.source_key).join(", ")}`,
    );
  if (impacts.length === 0) return [];
  const unowned = (
    await client.query(
      "SELECT i.id FROM impact_espece i WHERE dossier=$1 AND NOT EXISTS (SELECT 1 FROM onagre_import.identity l WHERE l.table_name='impact_espece' AND l.target_id=i.id::text AND l.dossier_key=$2)",
      [dossierId, sample.identity.key],
    )
  ).rows;
  if (unowned.length > 0)
    throw new Error("Unowned species impacts exist; reconcile before importing");
  const results = [];
  for (const row of impacts) {
    const activity = activityLabels.get(row.sourceKey.split(":").at(-1)) ?? null;
    const result = await writeRecord(
      client,
      sample.identity.key,
      row.sourceKey,
      "impact_espece",
      { ...row.values, source_file: null, onagre_activity: activity },
      { dossier: dossierId },
    );
    if (result.preserved.length > 0)
      throw new Error("Species impacts were edited locally; reconcile before importing");
    results.push(result);
  }
  return results;
}
function checkImpact(v, { species, types, methods, pursuits }) {
  const { classification } = v;
  const taxon = species.find(
    (row) => row.cd_ref === v.cd_ref && row.classification === classification,
  );
  const type = types.find(
    (row) => row.identifiant_pitchou === v.impact_type && row.classification === classification,
  );
  if (!taxon || (v.impact_type !== null && !type))
    throw new Error("Species or impact reference no longer matches the proposal");
  const method = methods.find(
    (row) => row.code === v.impact_methode && row.classification === classification,
  );
  const pursuit = pursuits.find(
    (row) => row.code === v.impact_moyen_de_poursuite && row.classification === classification,
  );
  if (
    (v.impact_methode !== null && (!method || !type?.critere_methode)) ||
    (v.impact_moyen_de_poursuite !== null && (!pursuit || !type?.critere_moyen_de_poursuite))
  )
    throw new Error("Method or pursuit is not applicable to the impact");
  for (const key of ["nombre_individus", "nids", "oeufs", "surface_habitat_detruit"])
    if (v[key] !== null && !type?.[`critere_${key}`])
      throw new Error("Quantity is not applicable to the impact");
}
