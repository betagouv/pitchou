import { expect, test } from "vitest";
import { summaryActeurs } from "./dossierActeur.ts";
import type { DossierActeur } from "@pitchou/types/dossierActeur.ts";

const personne = {
  first_names: "Jean",
  last_name: "Dupont",
  email: null,
  address: null,
  phone: null,
  role: null,
};

test("the dossiers list keeps only the déposants, mandataires and bénéficiaires, with these involvements only", () => {
  const acteurs: DossierActeur[] = [
    { involvements: ["beneficiaire_demarche_numerique", "deposant"], ...personne },
    { involvements: ["mandataire"], ...personne, last_name: "Martin" },
    { involvements: ["personne_contact"], ...personne, last_name: "Leroy" },
    { involvements: ["beneficiaire", "personne_contact"], ...personne, last_name: "Bernard" },
  ];
  expect(summaryActeurs(acteurs)).toEqual([
    { involvements: ["deposant"], ...personne },
    { involvements: ["mandataire"], ...personne, last_name: "Martin" },
    { involvements: ["beneficiaire"], ...personne, last_name: "Bernard" },
  ]);
});

test("the dossiers list keeps only the names of the bénéficiaires", () => {
  const contact = {
    email: "jean@test.fr",
    address: "1 rue des Lilas",
    phone: "0612345678",
    role: "Gérant",
  };
  expect(
    summaryActeurs([
      { involvements: ["beneficiaire"], ...personne, ...contact },
      { involvements: ["beneficiaire", "deposant"], ...personne, ...contact, last_name: "Martin" },
    ]),
  ).toEqual([
    { involvements: ["beneficiaire"], ...personne },
    { involvements: ["beneficiaire", "deposant"], ...personne, ...contact, last_name: "Martin" },
  ]);
});
