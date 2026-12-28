import { describe, expect, test } from "vitest";
import {
  SANS_DEPARTEMENT,
  departementFilterOptions,
  matchesDepartement,
} from "./departementFilter.ts";

describe("departementFilterOptions", () => {
  const options = departementFilterOptions([
    { departements: ["13", "83"] },
    { departements: ["13"] },
    { departements: [] },
  ]);

  test("starts with the 'all' and 'not set' choices and their counts", () => {
    expect(options.slice(0, 2)).toEqual([
      { value: "", label: "Tous les départements", count: 3 },
      { value: SANS_DEPARTEMENT, label: "Département non renseigné", count: 1 },
    ]);
  });

  test("counts a project in each of its departements and keeps the empty ones", () => {
    expect(options).toContainEqual({ value: "13", label: "13 - Bouches-du-Rhône", count: 2 });
    expect(options).toContainEqual({ value: "83", label: "83 - Var", count: 1 });
    expect(options).toContainEqual({ value: "34", label: "34 - Hérault", count: 0 });
  });
});

describe("matchesDepartement", () => {
  const multi = { departements: ["13", "83"] };
  const sans = { departements: [] };

  test("keeps every project without a filter", () => {
    expect(matchesDepartement(multi, "")).toBe(true);
    expect(matchesDepartement(sans, "")).toBe(true);
  });

  test("keeps a project when any of its departements matches", () => {
    expect(matchesDepartement(multi, "13")).toBe(true);
    expect(matchesDepartement(multi, "83")).toBe(true);
    expect(matchesDepartement(multi, "34")).toBe(false);
    expect(matchesDepartement(sans, "13")).toBe(false);
  });

  test("the 'not set' choice keeps only the projects without departement", () => {
    expect(matchesDepartement(sans, SANS_DEPARTEMENT)).toBe(true);
    expect(matchesDepartement(multi, SANS_DEPARTEMENT)).toBe(false);
  });
});
