import { expect, test } from "vitest";
import { isPersonneMoraleSansSiret } from "./personneMoraleSansSiret.ts";

const personneMorale = {
  type: "personne_morale_sans_siret",
  name: "Commune de Tours",
  address: null,
  siren: null,
};

test("a personne morale sans SIRET only needs a name, and may carry a nine digit SIREN", () => {
  expect(isPersonneMoraleSansSiret(personneMorale)).toBe(true);
  expect(isPersonneMoraleSansSiret({ ...personneMorale, siren: "123456789" })).toBe(true);
  for (const siren of [123456789, "12345678", "1234567890", "123 456 789", "abcdefghi"]) {
    expect(isPersonneMoraleSansSiret({ ...personneMorale, siren })).toBe(false);
  }
});

test("the name is nonblank, while address may be null", () => {
  expect(isPersonneMoraleSansSiret({ ...personneMorale, name: " \t\n" })).toBe(false);
  expect(isPersonneMoraleSansSiret({ ...personneMorale, name: undefined })).toBe(false);
  for (const value of [null, undefined, [], {}, { ...personneMorale, type: "entreprise" }]) {
    expect(isPersonneMoraleSansSiret(value)).toBe(false);
  }
  expect(isPersonneMoraleSansSiret({ ...personneMorale, address: 42 })).toBe(false);
  expect(isPersonneMoraleSansSiret({ ...personneMorale, address: undefined })).toBe(false);
  expect(isPersonneMoraleSansSiret({ ...personneMorale, address: "1 rue de la Mairie" })).toBe(
    true,
  );
});
