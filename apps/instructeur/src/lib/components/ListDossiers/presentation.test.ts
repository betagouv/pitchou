import { expect, test } from "vitest";
import { applicant } from "./presentation.ts";
import { dossierIsFollowed } from "./filtering.ts";
import { dossierId, makeDossier } from "./testHelpers.ts";
import type { DossierSummary } from "@pitchou/types/API_Pitchou.ts";
import type { DossierActeur } from "@pitchou/types/dossierActeur.ts";

const morale = (legal_name: string | null) =>
  makeDossier({
    porteur_de_projet: { type: "personne_morale", siret: "12345678900012", legal_name },
  } as Partial<DossierSummary>);
const physique = (last_name: string | null, first_names: string | null) =>
  makeDossier({
    porteur_de_projet: { type: "personne_physique", last_name, first_names },
  } as Partial<DossierSummary>);

const name = (dossier: DossierSummary) => applicant(dossier).name;
const acteur = (
  involvements: DossierActeur["involvements"],
  last_name: string | null,
  first_names: string | null,
): DossierActeur => ({
  involvements,
  first_names,
  last_name,
  email: null,
  address: null,
  phone: null,
  role: null,
});

test("applicant names show the porteur de projet without its SIRET", () => {
  expect(name(morale("Association des marais"))).toBe("Association des marais");
  expect(name(morale(null))).toBe("Non renseigné");
  expect(name(physique("Martin", "Jeanne"))).toBe("Martin Jeanne");
  expect(name(physique("Martin", null))).toBe("Martin");
  expect(name(physique(null, "Jeanne"))).toBe("Jeanne");
  expect(applicant(physique("Martin", "Jeanne")).role).toBe("Porteur de projet");
});

test("applicant names do not fall back on the deposant without porteur", () => {
  expect(applicant(makeDossier())).toEqual({ role: "Porteur de projet", name: "Non renseigné" });
  expect(name(makeDossier({ acteurs: [acteur(["deposant"], "Martin", "Jeanne")] }))).toBe(
    "Non renseigné",
  );
});

test("applicant names fall back on the first named bénéficiaire without a named porteur", () => {
  const acteurs = [
    acteur(["deposant"], "Durand", "Paul"),
    acteur(["beneficiaire"], null, null),
    acteur(["beneficiaire", "personne_contact"], "Martin", "Jeanne"),
    acteur(["beneficiaire"], "Bernard", null),
  ];
  expect(applicant(makeDossier({ acteurs }))).toEqual({
    role: "Bénéficiaire",
    name: "Martin Jeanne",
  });
  expect(applicant({ ...morale(null), acteurs })).toEqual({
    role: "Bénéficiaire",
    name: "Martin Jeanne",
  });
  expect(applicant({ ...morale("Association des marais"), acteurs })).toEqual({
    role: "Porteur de projet",
    name: "Association des marais",
  });
});

test("applicant names ignore the bénéficiaire Démarche Numérique", () => {
  expect(
    name(
      makeDossier({ acteurs: [acteur(["beneficiaire_demarche_numerique"], "Martin", "Jeanne")] }),
    ),
  ).toBe("Non renseigné");
});

test("unassigned status checks every loaded follower, not only the current user", () => {
  const relations = new Map([
    ["me@example.org", new Set([dossierId(1)])],
    ["colleague@example.org", new Set([dossierId(2)])],
  ]);
  expect(dossierIsFollowed(dossierId(1), relations)).toBe(true);
  expect(dossierIsFollowed(dossierId(2), relations)).toBe(true);
  expect(dossierIsFollowed(dossierId(3), relations)).toBe(false);
  relations.get("colleague@example.org")?.delete(dossierId(2));
  expect(dossierIsFollowed(dossierId(2), relations)).toBe(false);
});
