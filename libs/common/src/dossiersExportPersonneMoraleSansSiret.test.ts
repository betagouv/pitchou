import { expect, test } from "vitest";
import type { ExportDossier } from "@pitchou/types/dossierExport.ts";
import { dossierExportRow } from "./dossiersExport.ts";
const dossier = (overrides: Partial<ExportDossier>) =>
  ({
    prescriptions: [],
    followers: [],
    especes: [],
    avis: [],
    decisions: [],
    ...overrides,
  }) as ExportDossier;

test("exports a personne morale sans SIRET with its optional SIREN, without inventing a SIRET", () => {
  const personneMorale = {
    type: "personne_morale_sans_siret" as const,
    name: "Association des marais",
    siren: null,
    address: null,
  };
  expect(dossierExportRow(dossier({ personne_morale_sans_siret: personneMorale }))[7]).toBe(
    "Association des marais",
  );
  expect(
    dossierExportRow(
      dossier({ personne_morale_sans_siret: { ...personneMorale, siren: "123456789" } }),
    )[7],
  ).toBe("Association des marais ; SIREN 123456789");
});
