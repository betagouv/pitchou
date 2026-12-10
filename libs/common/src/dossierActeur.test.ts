import { expect, test } from "vitest";
import { summaryActeurs } from "./dossierActeur.ts";
import type { DossierActeur } from "@pitchou/types/dossierActeur.ts";

const name = { first_names: "Jean", last_name: "Dupont" };
const personne = {
  ...name,
  email: "jean@example.test",
  address: "1 rue des Lilas",
  phone: "0612345678",
  role: "Gérant",
};

test("the dossiers list keeps only names and searchable involvements", () => {
  const acteurs: DossierActeur[] = [
    { involvements: ["beneficiaire_demarche_numerique", "deposant"], ...personne },
    { involvements: ["mandataire"], ...personne, last_name: "Martin" },
    { involvements: ["personne_contact"], ...personne, last_name: "Leroy" },
    { involvements: ["beneficiaire", "personne_contact"], ...personne, last_name: "Bernard" },
    { involvements: ["beneficiaire", "deposant"], ...personne, last_name: "Robert" },
  ];
  expect(summaryActeurs(acteurs)).toStrictEqual([
    { involvements: ["deposant"], ...name },
    { involvements: ["mandataire"], ...name, last_name: "Martin" },
    { involvements: ["beneficiaire"], ...name, last_name: "Bernard" },
    { involvements: ["beneficiaire", "deposant"], ...name, last_name: "Robert" },
  ]);
});
