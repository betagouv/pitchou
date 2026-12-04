import { expect, test } from "vitest";
import { parseMinimalCreationRelations } from "./minimalCreation.ts";
import { parseDossierRelations } from "./relationsValidation.ts";

const personneMorale = { name: "Association des marais", address: "Adresse déclarée", siren: null };
const relations = (value: unknown) => ({
  demandeur_type: "personne_morale_sans_siret",
  demandeur_personne_physique: null,
  demandeur_personne_morale: null,
  demandeur_personne_morale_sans_siret: value,
  identites: [],
});

test("accepts a personne morale without a fictitious SIRET or contact", () => {
  expect(
    parseMinimalCreationRelations({
      porteur_de_projet: { type: "personne_morale_sans_siret", ...personneMorale },
    }),
  ).toEqual(relations(personneMorale));
  expect(parseDossierRelations(relations(personneMorale))).toEqual(relations(personneMorale));
});

test("accepts a nine digit SIREN", () => {
  const withSiren = { ...personneMorale, siren: "123456789" };
  expect(parseDossierRelations(relations(withSiren))).toEqual(relations(withSiren));
});

test.each([
  { name: " " },
  { siren: "123" },
  { siret: "12345678900012" },
  { id: 1 },
  { source: "Onagre" },
  { verification_status: "verified" },
])("rejects invalid personne morale sans SIRET %j", (change) => {
  expect(() => parseDossierRelations(relations({ ...personneMorale, ...change }))).toThrow();
});

test("rejects simultaneous personne morale sans SIRET and establishment identities", () => {
  expect(() =>
    parseDossierRelations({
      ...relations(personneMorale),
      demandeur_personne_morale: { siret: "12345678900012" },
    }),
  ).toThrow();
  expect(() =>
    parseDossierRelations({ ...relations(personneMorale), demandeur_type: "personne_morale" }),
  ).toThrow();
});
