import { describe, expect, test } from "vitest";

import {
  emptyPorteurForm,
  firstInvalidPorteurFieldId,
  porteurFormErrors,
  porteurPayload,
} from "./createDossierPorteur.ts";

describe("porteurFormErrors", () => {
  test("requires a porteur type", () => {
    expect(Object.keys(porteurFormErrors(emptyPorteurForm()))).toEqual(["type"]);
  });

  test("requires the last and first names of a personne physique", () => {
    const form = { ...emptyPorteurForm(), type: "personne_physique" as const, firstNames: " " };
    expect(Object.keys(porteurFormErrors(form))).toEqual(["lastName", "firstNames"]);
    expect(porteurFormErrors({ ...form, lastName: "Martin", firstNames: "Camille" })).toEqual({});
  });

  test("requires a 14 digits SIRET for a personne morale", () => {
    const form = { ...emptyPorteurForm(), type: "entreprise" as const };
    expect(porteurFormErrors(form).siret).toBe("Renseignez le numéro de SIRET.");
    expect(porteurFormErrors({ ...form, siret: "1234" }).siret).toBe(
      "Le numéro de SIRET doit contenir 14 chiffres.",
    );
    expect(porteurFormErrors({ ...form, siret: "432 296 234 00029" })).toEqual({});
  });
});

test("the focus goes to the first invalid input, inside the personne morale sans SIRET too", () => {
  expect(firstInvalidPorteurFieldId(emptyPorteurForm())).toBe("new-porteur-physique");
  const form = { ...emptyPorteurForm(), type: "personne_morale_sans_siret" as const };
  expect(firstInvalidPorteurFieldId(form)).toBe("personne-morale-sans-siret-name");
  const named = { name: "Association", address: "", siren: "123" };
  expect(firstInvalidPorteurFieldId({ ...form, personneMoraleSansSiret: named })).toBe(
    "personne-morale-sans-siret-siren",
  );
  const valid = { ...named, siren: "123 456 789" };
  expect(firstInvalidPorteurFieldId({ ...form, personneMoraleSansSiret: valid })).toBeUndefined();
});

test("the payload only carries the fields of the chosen type", () => {
  const form = {
    ...emptyPorteurForm(),
    type: "entreprise" as const,
    lastName: "x",
    firstNames: "y",
    siret: "432 296 234 00029",
  };
  expect(porteurPayload(form)).toEqual({ type: "entreprise", siret: "43229623400029" });
  expect(porteurPayload({ ...form, type: "personne_physique", lastName: " Martin " })).toEqual({
    type: "personne_physique",
    last_name: "Martin",
    first_names: "y",
  });
});
