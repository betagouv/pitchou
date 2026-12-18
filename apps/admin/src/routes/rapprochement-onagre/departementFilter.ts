import { departementLabel, departements } from "@pitchou/common/departements.ts";
import type { RapprochementProjetResume } from "@pitchou/types/onagreRapprochement.ts";

/** Filter value selecting the projects without any departement. */
export const SANS_DEPARTEMENT = "none";

export const departementFilterOptions = [
  { value: "", label: "Tous les départements" },
  { value: SANS_DEPARTEMENT, label: "Département non renseigné" },
  ...departements.map(({ code }) => ({ value: code, label: departementLabel(code) })),
];

/** "" keeps every project; a project with several departements matches each of them. */
export function matchesDepartement(
  projet: Pick<RapprochementProjetResume, "departements">,
  filter: string,
): boolean {
  if (!filter) return true;
  if (filter === SANS_DEPARTEMENT) return projet.departements.length === 0;
  return projet.departements.includes(filter);
}
