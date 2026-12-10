import { expect, test } from "vitest";
import {
  personneMoraleSansSiretForm,
  personneMoraleSansSiretErrors,
  personneMoraleSansSiretPayload,
} from "./personneMoraleSansSiret.ts";
import { emptyPorteurForm, porteurFormErrors, porteurPayload } from "./createDossierPorteur.ts";

const personneMorale = { name: " Syndicat des marais ", address: null, siren: null };

test("minimal creation requires a name and carries only the selected identity", () => {
  const form = { ...emptyPorteurForm(), type: "personne_morale_sans_siret" as const };
  expect(porteurFormErrors(form)).toHaveProperty("personneMoraleSansSiret");
  form.personneMoraleSansSiret = personneMoraleSansSiretForm(personneMorale);
  expect(porteurFormErrors(form)).toEqual({});
  expect(porteurPayload(form)).toEqual({
    type: "personne_morale_sans_siret",
    name: "Syndicat des marais",
    address: null,
    siren: null,
  });
});

test("the SIREN is optional and must have nine digits when given", () => {
  const form = personneMoraleSansSiretForm(personneMorale);
  form.siren = "123";
  expect(personneMoraleSansSiretErrors(form)).toEqual({
    siren: "Le numéro de SIREN doit contenir 9 chiffres.",
  });
  form.siren = "123 456 789";
  form.address = " 1 rue des Marais ";
  expect(personneMoraleSansSiretErrors(form)).toEqual({});
  expect(personneMoraleSansSiretPayload(form)).toEqual({
    name: "Syndicat des marais",
    address: "1 rue des Marais",
    siren: "123456789",
  });
});
