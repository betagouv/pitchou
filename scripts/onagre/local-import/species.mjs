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
/** Groups the impacts Pitchou cannot tell apart: a dossier holds each of them once. */
export function groupIdenticalImpacts(impacts) {
  const groups = new Map();
  for (const impact of impacts) {
    const key = JSON.stringify(fields.map((field) => impact.values[field]));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(impact);
  }
  return [...groups.values()];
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
  for (const group of groupIdenticalImpacts(impacts))
    results.push(
      ...(await writeGroup(
        client,
        sample.identity.key,
        dossierId,
        group,
        existing,
        activityLabels,
      )),
    );
  return results;
}
/** Writes identical impacts as one row that lists all their activities. */
async function writeGroup(client, dossierKey, dossierId, group, existing, activityLabels) {
  // Keep the row an earlier import wrote. When none is left, a known identity still prevents
  // recreating an impact deleted in Pitchou.
  const known = existing.filter((entry) =>
    group.some((impact) => impact.sourceKey === entry.source_key),
  );
  const live = known.filter((entry) => entry.live);
  // Rows edited in Pitchou, or still linked to a generated workbook, are not true duplicates.
  if (live.length > 1)
    throw new Error(
      `Several rows exist for identical species impacts; reconcile before importing: ${live.map((entry) => entry.source_key).join(", ")}`,
    );
  const kept = live[0] ?? known[0];
  const sourceKey = kept?.source_key ?? group[0].sourceKey;
  const activities = new Set(
    group.map((impact) => activityLabels.get(impact.sourceKey.split(":").at(-1))).filter(Boolean),
  );
  const result = await writeRecord(
    client,
    dossierKey,
    sourceKey,
    "impact_espece",
    {
      ...group[0].values,
      source_file: null,
      onagre_activity: [...activities].join(" ; ") || null,
    },
    { dossier: dossierId },
  );
  if (result.preserved.length > 0)
    throw new Error("Species impacts were edited locally; reconcile before importing");
  const merged = group
    .filter((impact) => impact.sourceKey !== sourceKey)
    .map((impact) => ({
      sourceKey: impact.sourceKey,
      table: "impact_espece",
      targetId: result.targetId,
      status: result.status === "deleted" ? "deleted" : "merged",
      preserved: [],
    }));
  return [result, ...merged];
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
