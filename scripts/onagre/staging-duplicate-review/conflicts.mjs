import { assertNoUnreviewedDuplicates } from "../local-import/reconciliation.mjs";
import { needsTeamReview } from "./build.mjs";

/** Reuses the importer's own reconciliation check, keeping only look-alike conflicts. */
export async function reviewableConflicts(client, projects) {
  try {
    await assertNoUnreviewedDuplicates(client, projects);
    return [];
  } catch (error) {
    if (!error.reconciliation) throw error;
    return error.reconciliation.filter(({ candidates }) => needsTeamReview(candidates));
  }
}

export async function readTargets(client, ids) {
  const rows = (
    await client.query(
      `SELECT d.id, d.name, d.onagre_demande_identifier, d.ddep_depot_date,
        to_char(d.depot_date AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS depot_date,
        d.departments, d.communes,
        ARRAY(SELECT a.signature_date::text FROM decision_administrative a
          WHERE a.dossier = d.id AND a.signature_date IS NOT NULL ORDER BY a.signature_date) AS signatures
      FROM dossier d WHERE d.id = ANY($1::integer[])`,
      [ids],
    )
  ).rows;
  return new Map(rows.map((row) => [row.id, row]));
}

export async function readExistingReviews(client) {
  return (await client.query("SELECT project_id, payload FROM onagre_duplicate_project")).rows;
}
