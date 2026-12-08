import { afterEach, expect, test, vi } from "vitest";
import { indexDossier88444Champs, type Dossier88444KeyMap } from "./fieldMaps.ts";
import { makeDossierLocationColumns88444 } from "./locationColumns.ts";

afterEach(() => vi.restoreAllMocks());

test("a missing location reports a safe error to the sync worker", () => {
  const keyToChamp: Dossier88444KeyMap = new Map([
    ["Le projet se situe au niveau…", "location-scope"],
  ]);
  const fields = [
    {
      id: "location-scope",
      champDescriptorId: "location-scope",
      __typename: "DropDownListChamp",
      label: "Localisation",
      stringValue: "d'une ou plusieurs communes",
      updatedAt: "2026-07-15T00:00:00Z",
      prefilled: false,
    },
  ];
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(() =>
    makeDossierLocationColumns88444(fields, indexDossier88444Champs(fields), keyToChamp),
  ).toThrow("Localisation du projet manquante");
  expect(warn).toHaveBeenCalledExactlyOnceWith("Localisation du projet manquante.");
});
