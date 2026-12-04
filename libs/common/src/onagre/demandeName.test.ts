import { expect, test } from "vitest";
import { onagreDemandeName, onagreDemandeRank } from "./demandeName.ts";

test("a demande is named after its project and the rank ending its Onagre reference", () => {
  expect(onagreDemandeName("Effarouchement oiseaux aéroport", "2021-01158-041-005")).toBe(
    "Effarouchement oiseaux aéroport 005",
  );
  expect(onagreDemandeRank("2016-00208-0FT-001")).toBe("001");
  expect(onagreDemandeName("Projet sans demande", null)).toBe("Projet sans demande");
  expect(onagreDemandeRank("Demande 2021-01158-041-005")).toBeUndefined();
  expect(onagreDemandeRank("2022-09-14d-00291")).toBeUndefined();
});
