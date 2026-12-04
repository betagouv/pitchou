import { expect, test } from "vitest";
import {
  personneMoraleSansSiretForm,
  personneMoraleSansSiretErrors,
  personneMoraleSansSiretPayload,
} from "./personneMoraleSansSiret.ts";
import { emptyPorteurForm, porteurFormErrors, porteurPayload } from "./createDossierPorteur.ts";
import {
  buildDossierRelations,
  createDossierAdminRelationsModel,
} from "./[dossierId]/dossierAdminFormModel/relationsModel.ts";
import type { AdminDossierDetail } from "#lib/actions/adminDossiers.ts";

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

test("legacy editor retains the personne morale and does not fabricate a physical demandeur", () => {
  const model = createDossierAdminRelationsModel({
    porteur_de_projet: { type: "personne_morale_sans_siret", ...personneMorale },
    acteurs: [],
  } as unknown as AdminDossierDetail);
  expect(model.demandeurType).toBe("personne_morale_sans_siret");
  expect(buildDossierRelations(model)).toEqual({
    demandeur_type: "personne_morale_sans_siret",
    demandeur_personne_morale_sans_siret: { ...personneMorale, name: "Syndicat des marais" },
    demandeur_personne_physique: null,
    demandeur_personne_morale: null,
    identites: [],
  });
  model.demandeurType = "personne_morale";
  model.personneMorale.siret = "43229623400029";
  expect(buildDossierRelations(model)).not.toHaveProperty("demandeur_personne_morale_sans_siret");
});
