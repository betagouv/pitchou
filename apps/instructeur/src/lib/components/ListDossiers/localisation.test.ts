import { describe, expect, test, vi } from "vitest";
import {
  listAssignedDepartements,
  listAvailableDepartements,
  defaultDossiersQuery,
  readDossiersQuery,
  buildDossiersSearchParams,
  changeLocalisation,
  clearFilters,
  buildActiveFilterChips,
  countActiveFilters,
  buildSearchEvent,
} from "./listModel.ts";
import { navigateDossiers } from "./navigation.ts";
import { makeDossier } from "./testHelpers.ts";

const assigned = defaultDossiersQuery();
const france = changeLocalisation(assigned, "france");

test("national options retain official departments and unknown codes", () => {
  const options = listAvailableDepartements([
    makeDossier({ access: "lecture", departments: ["unknown"] }),
  ]);
  expect(options).toContainEqual({ code: "75", name: "Paris" });
  expect(options).toContainEqual({ code: "unknown", name: "unknown" });
});

test("assigned options list the given territories, sorted, with their names", () => {
  expect(listAssignedDepartements(new Set(["49", "unknown", "33"]))).toEqual([
    { code: "33", name: "Gironde" },
    { code: "49", name: "Maine-et-Loire" },
    { code: "unknown", name: "unknown" },
  ]);
});

describe("localisation URL and reset", () => {
  test("duplicate department params cannot create duplicate keyed chips", () => {
    const query = readDossiersQuery(new URLSearchParams("departement=44&departement=44"));
    expect(query.departement).toEqual(["44"]);
    expect(buildActiveFilterChips(query)).toHaveLength(1);
  });

  test.each(["assigned", "france"] as const)(
    "round-trips all department states in %s",
    (localisation) => {
      for (const departementSelection of ["all", "none", "custom"] as const) {
        const query = {
          ...assigned,
          localisation,
          departementSelection,
          departement: departementSelection === "custom" ? ["33", "49"] : [],
        };
        expect(readDossiersQuery(buildDossiersSearchParams(query))).toEqual(query);
      }
      expect(buildDossiersSearchParams(assigned).toString()).toBe("");
    },
  );

  test("preserves historical department URLs as custom selections", () => {
    expect(readDossiersQuery(new URLSearchParams("departement=33&departement=49"))).toMatchObject({
      localisation: "assigned",
      departementSelection: "custom",
      departement: ["33", "49"],
    });
    expect(
      readDossiersQuery(new URLSearchParams("localisation=invalid&departements=invalid")),
    ).toEqual(assigned);
    expect(readDossiersQuery(new URLSearchParams("departements=custom"))).toMatchObject({
      departementSelection: "none",
    });
  });

  test("scope changes reset departments and pagination but retain unrelated filters", () => {
    const query = {
      ...assigned,
      text: "marais",
      departementSelection: "custom" as const,
      departement: ["44"],
      page: 3,
    };
    const next = changeLocalisation(query, "france");
    expect(next).toEqual({ ...france, text: "marais" });
    expect(query.departement).toEqual(["44"]);
    expect(clearFilters({ ...next, departementSelection: "none" })).toEqual({
      ...assigned,
      text: "marais",
    });
  });

  test("navigation persists national none, returns to the path on reset and only adds history for validated changes", async () => {
    const goto = vi.fn();
    const list = new URL("http://localhost/tous-les-dossiers");
    const none = { ...france, departementSelection: "none" as const };
    expect(await navigateDossiers(goto, list, none)).toBe(true);
    expect(goto.mock.lastCall).toEqual([
      "?localisation=france&departements=none",
      { replace: false, reset: false },
    ]);
    const nationalNone = new URL("?localisation=france&departements=none", list);
    await navigateDossiers(goto, nationalNone, assigned, true);
    expect(goto.mock.lastCall).toEqual(["/tous-les-dossiers", { replace: true, reset: false }]);
    goto.mockClear();
    expect(await navigateDossiers(goto, nationalNone, none)).toBe(false);
    expect(await navigateDossiers(goto, list, assigned)).toBe(false);
    expect(goto).not.toHaveBeenCalled();
  });
});

test("chips and analytics distinguish France, none and custom", () => {
  const query = { ...france, departementSelection: "none" as const };
  const chips = buildActiveFilterChips(query);
  expect(chips.map(({ label }) => label)).toEqual([
    "France entière (lecture seule)",
    "Aucun département",
  ]);
  expect(countActiveFilters(query)).toBe(chips.length);
  expect(chips[0].next).toEqual(assigned);
  expect(chips[1].next).toEqual(france);
  const custom = { ...france, departementSelection: "custom" as const, departement: ["49"] };
  expect(buildActiveFilterChips(custom)[1].next).toEqual(france);
  const context = { email: "instructeur@example.org", instructeurCount: 0 };
  expect(buildSearchEvent(query, 0, context).filters).toMatchObject({
    localisation: "france",
    departementSelection: "none",
  });
  expect(buildSearchEvent(custom, 2, context).filters).toMatchObject({
    localisation: "france",
    departementSelection: "custom",
    departements: ["49"],
  });
});
