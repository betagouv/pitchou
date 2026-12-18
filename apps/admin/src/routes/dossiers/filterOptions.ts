import { departementLabel, departements } from "@pitchou/common/departements.ts";
import {
  WITHOUT_VALUE_FILTER,
  type AdminGroupeInstructeurs,
} from "#lib/actions/adminDossierTypes.ts";
import type { SearchableOption } from "./SearchableSelect/options.ts";

export function primaryDepartmentFilterOptions(): SearchableOption[] {
  return [
    { value: "", label: "Tous les départements" },
    { value: WITHOUT_VALUE_FILTER, label: "Département non renseigné" },
    ...departements.map(({ code }) => ({ value: code, label: departementLabel(code) })),
  ];
}

export function groupeFilterOptions(groupes: AdminGroupeInstructeurs[]): SearchableOption[] {
  return [
    { value: "", label: "Tous les groupes" },
    { value: WITHOUT_VALUE_FILTER, label: "Aucun groupe" },
    ...groupes.map(({ id, name, active }) => ({
      value: id,
      label: active ? name : `${name} (inactif)`,
    })),
  ];
}
