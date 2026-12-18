import { describe, expect, test } from "vitest";
import { WITHOUT_VALUE_FILTER } from "#lib/actions/adminDossierTypes.ts";
import { groupeFilterOptions, primaryDepartmentFilterOptions } from "./filterOptions.ts";

describe("primaryDepartmentFilterOptions", () => {
  test("starts with the 'all' and 'not set' choices, then every departement", () => {
    const options = primaryDepartmentFilterOptions();
    expect(options.slice(0, 2)).toEqual([
      { value: "", label: "Tous les départements" },
      { value: WITHOUT_VALUE_FILTER, label: "Département non renseigné" },
    ]);
    expect(options).toContainEqual({ value: "34", label: "34 - Hérault" });
    expect(options).toContainEqual({ value: "99", label: "99 - Étranger" });
  });
});

describe("groupeFilterOptions", () => {
  test("lists every groupe after the 'all' and 'none' choices, flagging inactive ones", () => {
    const options = groupeFilterOptions([
      { id: "g-1", name: "DDT Hérault", demarche_number: null, active: true },
      { id: "g-2", name: "Ancien groupe", demarche_number: null, active: false },
    ]);
    expect(options).toEqual([
      { value: "", label: "Tous les groupes" },
      { value: WITHOUT_VALUE_FILTER, label: "Aucun groupe" },
      { value: "g-1", label: "DDT Hérault" },
      { value: "g-2", label: "Ancien groupe (inactif)" },
    ]);
  });
});
