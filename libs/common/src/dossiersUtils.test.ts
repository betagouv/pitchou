import { expect, test } from "vitest";
import { DossierFullToDossierSummary } from "./dossiersUtils.ts";
import type { DossierFull } from "@pitchou/types/API_Pitchou.ts";

const full = {
  id: 1,
  name: "Demande title",
  evenementsPhase: [],
  avisExpert: [],
  acteurs: [],
  especesImpactees: { impacts: [] },
} as unknown as DossierFull;

test("keeps the DDEP deposit date as the same calendar day the list reads", () => {
  const ddep = new Date(2025, 2, 30);
  expect(DossierFullToDossierSummary({ ...full, ddep_depot_date: ddep }).ddep_depot_date).toEqual(
    new Date(2025, 2, 30),
  );
});

test("opening a dossier keeps its Onagre creator searchable in the list", () => {
  expect(
    DossierFullToDossierSummary({ ...full, onagreDemandeCreator: "DUPONT Marie" })
      .onagreDemandeCreator,
  ).toBe("DUPONT Marie");
});
