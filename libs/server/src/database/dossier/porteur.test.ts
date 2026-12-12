import { expect, test } from "vitest";
import { withPorteurDeProjet } from "./porteur.ts";

const empty = {
  porteur_personne_physique: null,
  porteur_personne_morale: null,
  porteur_personne_morale_sans_siret: null,
  porteur_pp_last_name: null,
  porteur_entreprise_siret: null,
};

test("a personne physique porteur becomes a typed object and its flat columns are removed", () => {
  const dossier = withPorteurDeProjet({
    id: 1,
    ...empty,
    porteur_personne_physique: 7,
    porteur_pp_last_name: "Martin",
    porteur_pp_first_names: "Camille",
  });
  expect(dossier).toEqual({
    id: 1,
    porteur_de_projet: {
      type: "personne_physique",
      first_names: "Camille",
      last_name: "Martin",
      email: null,
      address: null,
      phone: null,
      role: null,
    },
  });
});

test("a personne morale porteur carries the entreprise", () => {
  const { porteur_de_projet } = withPorteurDeProjet({
    ...empty,
    porteur_personne_morale: "12345678900001",
    porteur_entreprise_siret: "12345678900001",
    porteur_entreprise_legal_name: "EDF",
  });
  expect(porteur_de_projet).toMatchObject({
    type: "entreprise",
    siret: "12345678900001",
    legal_name: "EDF",
    address: null,
  });
});

test("a dossier without porteur gets null", () => {
  expect(withPorteurDeProjet({ id: 2, ...empty })).toEqual({ id: 2, porteur_de_projet: null });
});

test("a personne morale sans SIRET is read without leaking database identifiers", () => {
  expect(
    withPorteurDeProjet({
      id: 2,
      ...empty,
      porteur_personne_morale_sans_siret: 4,
      porteur_sans_siret_name: "Commune de Tours",
      porteur_sans_siret_siren: "123456789",
    }),
  ).toEqual({
    id: 2,
    porteur_de_projet: {
      type: "personne_morale_sans_siret",
      name: "Commune de Tours",
      address: null,
      siren: "123456789",
    },
  });
});
