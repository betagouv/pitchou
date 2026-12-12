import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import type { AdminDossierDetail } from "#lib/actions/adminDossiers.ts";
import PersonneMoraleSansSiretIntakeFixture from "../../../tests/PersonneMoraleSansSiretIntakeFixture.svelte";

afterEach(cleanup);

const personneMorale = {
  type: "personne_morale_sans_siret" as const,
  name: "Syndicat de l'Étang",
  address: "1 rue du Lac",
  siren: null,
};
const detail = {
  dossier: {
    id: 42,
    name: "Projet du lac",
    demarche_numerique_number: null,
    demarche_number: null,
    depot_date: null,
  },
  source: "pitchou",
  phase: "Accompagnement amont",
  managedByDn: false,
  porteur_de_projet: personneMorale,
  acteurs: [],
  groupes: [],
  evenementsPhase: [],
  piecesJointes: [],
  especesImpactees: null,
} satisfies AdminDossierDetail;

test("editing a personne morale sans SIRET shows only its name, address and SIREN", async () => {
  const onSave = vi.fn();
  render(PersonneMoraleSansSiretIntakeFixture, { detail, onSave });
  expect(screen.getByRole("radio", { name: "une personne morale sans SIRET" })).toBeChecked();
  expect(screen.getByLabelText(/^Nom/u)).toHaveValue("Syndicat de l'Étang");
  expect(screen.getByLabelText("Adresse")).toHaveValue("1 rue du Lac");
  expect(screen.queryByText(/Provenance|vérification|Source/u)).toBeNull();
  expect(screen.queryByLabelText(/Numéro de SIRET/u)).toBeNull();
  await fireEvent.click(screen.getByRole("button", { name: "Enregistrer le porteur" }));
  expect(onSave).toHaveBeenLastCalledWith({
    demandeur_type: "personne_morale_sans_siret",
    demandeur_personne_morale_sans_siret: {
      name: personneMorale.name,
      address: personneMorale.address,
      siren: null,
    },
    demandeur_personne_physique: null,
    demandeur_personne_morale: null,
    identites: [],
  });
  await fireEvent.input(screen.getByLabelText(/^SIREN/u), { target: { value: "123" } });
  await fireEvent.click(screen.getByRole("button", { name: "Enregistrer le porteur" }));
  expect(screen.getByText("Le numéro de SIREN doit contenir 9 chiffres.")).toBeTruthy();
  await fireEvent.input(screen.getByLabelText(/^SIREN/u), { target: { value: "123 456 789" } });
  await fireEvent.click(screen.getByRole("button", { name: "Enregistrer le porteur" }));
  expect(onSave.mock.lastCall?.[0].demandeur_personne_morale_sans_siret).toEqual({
    name: personneMorale.name,
    address: personneMorale.address,
    siren: "123456789",
  });
});

test("replacing it with a real SIRET leaves no personne morale sans SIRET or fabricated person in the payload", async () => {
  const onSave = vi.fn();
  render(PersonneMoraleSansSiretIntakeFixture, { detail, onSave });
  await fireEvent.click(screen.getByRole("radio", { name: "une personne morale avec SIRET" }));
  expect(screen.queryByLabelText(/^SIREN/u)).toBeNull();
  const siret = screen.getByLabelText(/Numéro de SIRET/u);
  expect(siret).toHaveValue("");
  await fireEvent.input(siret, { target: { value: "432 296 234 00029" } });
  await fireEvent.click(screen.getByRole("button", { name: "Enregistrer le porteur" }));
  expect(onSave.mock.lastCall?.[0]).toMatchObject({
    demandeur_type: "personne_morale",
    demandeur_personne_morale: { siret: "43229623400029" },
    demandeur_personne_physique: null,
  });
  expect(onSave.mock.lastCall?.[0]).not.toHaveProperty("demandeur_personne_morale_sans_siret");
  await fireEvent.click(screen.getByRole("radio", { name: "une personne morale sans SIRET" }));
  expect(screen.getByLabelText(/^SIREN/u)).toHaveValue("");
  expect(screen.getByLabelText("Adresse")).toHaveValue(personneMorale.address);
});

test("physical and SIRET porteurs retain their existing editing fields", async () => {
  render(PersonneMoraleSansSiretIntakeFixture, {
    detail: {
      ...detail,
      porteur_de_projet: {
        type: "personne_physique",
        last_name: "Martin",
        first_names: "Camille",
        email: null,
        address: null,
        phone: null,
        role: null,
      },
    },
    onSave: vi.fn(),
  });
  expect(screen.getByLabelText(/^Nom/u)).toHaveValue("Martin");
  expect(screen.getByLabelText(/^Prénom/u)).toHaveValue("Camille");
  cleanup();
  render(PersonneMoraleSansSiretIntakeFixture, {
    detail: {
      ...detail,
      porteur_de_projet: {
        type: "entreprise",
        siret: "43229623400029",
        legal_name: "Association existante",
      } as AdminDossierDetail["porteur_de_projet"],
    },
    onSave: vi.fn(),
  });
  expect(screen.getByLabelText(/Numéro de SIRET/u)).toHaveValue("43229623400029");
});
