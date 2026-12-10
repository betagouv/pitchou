import { assert, expect, test } from "vitest";

import { db } from "../setup/db.ts";
import { createInstructeurWithDossier } from "../factories/index.ts";
import { physique } from "../factories/porteurDeProjet.ts";

import { DossierFullToDossierSummary } from "@pitchou/common/dossiersUtils.ts";
import { getDossierFull, getDossiersSummariesForUser } from "@pitchou/server/database/dossier.ts";
import { savePorteursDeProjetAndActeurs } from "@pitchou/server/database/dossier_acteur.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { UserId } from "@pitchou/types/permissions.ts";

function personne(last_name: string, phone: string | null = null) {
  return { first_names: "Jean", last_name, email: null, address: null, phone, role: null };
}

test("the dossiers read by the instructeurs carry their acteurs, one per personne", async () => {
  const instructeur = await createInstructeurWithDossier(db);
  const userId = instructeur.id as UserId;
  const dossierId = instructeur.dossier.id as DossierId;
  const mandataire = {
    ...personne("Dupont", "0611111111"),
    email: "mandataire@example.test",
    address: "1 rue A",
    role: "Chargé de projet",
  };
  await savePorteursDeProjetAndActeurs(
    new Map([[dossierId, physique("Martin")]]),
    new Map([
      [
        dossierId,
        [
          { involvements: ["beneficiaire_demarche_numerique"], porteur: true },
          { involvements: ["mandataire", "deposant"], personne: mandataire },
          { involvements: ["personne_contact"], personne: personne("Leroy", "0612345678") },
          { involvements: ["beneficiaire"], personne: personne("Bernard", "0698765432") },
        ],
      ],
    ]),
    db,
  );

  const full = await getDossierFull(dossierId, userId, db);
  expect(full?.acteurs).toEqual([
    {
      involvements: ["beneficiaire_demarche_numerique"],
      first_names: "Camille",
      last_name: "Martin",
      email: "camille@test.fr",
      address: null,
      phone: null,
      role: null,
    },
    { involvements: ["mandataire", "deposant"], ...mandataire },
    { involvements: ["personne_contact"], ...personne("Leroy", "0612345678") },
    { involvements: ["beneficiaire"], ...personne("Bernard", "0698765432") },
  ]);

  const summary = (await getDossiersSummariesForUser(userId, db)).find(
    ({ id }) => id === dossierId,
  );
  expect(summary?.acteurs).toStrictEqual([
    { involvements: ["mandataire", "deposant"], first_names: "Jean", last_name: "Dupont" },
    { involvements: ["beneficiaire"], first_names: "Jean", last_name: "Bernard" },
  ]);
  assert(full);
  expect(DossierFullToDossierSummary(full).acteurs).toStrictEqual(summary?.acteurs);
});

test("a dossier without acteurs reads an empty list", async () => {
  const instructeur = await createInstructeurWithDossier(db);
  const userId = instructeur.id as UserId;

  expect((await getDossierFull(instructeur.dossier.id as DossierId, userId, db))?.acteurs).toEqual(
    [],
  );
  expect((await getDossiersSummariesForUser(userId, db))[0].acteurs).toEqual([]);
});
