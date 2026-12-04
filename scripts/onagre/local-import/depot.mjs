import { projetRow } from "./actors/source.mjs";

const civilDate = /^\d{4}-\d{2}-\d{2}$/u;

function checkedDate(value, field) {
  if (value === null || value === undefined) return null;
  if (
    typeof value !== "string" ||
    !civilDate.test(value) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    throw new Error(`Invalid source date ${field}`);
  return value;
}

/**
 * Owner rule: the dossier creation date is the earliest of the project reception date
 * and the demande reception date already prepared as `ddep_depot_date`.
 * Stored at midnight UTC, like the other historical Onagre civil dates.
 */
export function derivedDepotDate(sample) {
  const projet = projetRow(sample);
  if (!projet) throw new Error("Missing source projet row for depot_date");
  const dates = [
    checkedDate(projet.datereceptionprojet, "projet.datereceptionprojet"),
    checkedDate(sample.proposal.dossier.ddep_depot_date, "ddep_depot_date"),
  ].filter((date) => date !== null);
  if (dates.length === 0) return null;
  return `${dates.sort()[0]}T00:00:00.000Z`;
}
