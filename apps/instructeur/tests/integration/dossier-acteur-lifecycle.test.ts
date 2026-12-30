import { expect, test } from "vitest";

import { db } from "../setup/db.ts";
import { createDossier } from "../factories/dossier.ts";
import { count, physique } from "../factories/porteurDeProjet.ts";

import { deleteDossierByDSNumber } from "@pitchou/server/database/dossier.ts";
import { savePorteursDeProjetAndActeurs } from "@pitchou/server/database/dossier_acteur.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

function acteursOf(dossier: number) {
  return db("dossier_acteur")
    .select("involvement", "personne_physique")
    .where({ dossier })
    .orderBy("involvement");
}

test("deleting a dossier deletes its personnes physiques that no other dossier references", async () => {
  const deleted = await createDossier(db, { demarche_numerique_number: "910101" });
  const kept = await createDossier(db, { demarche_numerique_number: "910102" });
  await savePorteursDeProjetAndActeurs(
    new Map([
      [deleted.id as DossierId, physique("Martin")],
      [kept.id as DossierId, physique("Durand")],
    ]),
    new Map([
      [
        deleted.id as DossierId,
        [
          { involvements: ["deposant"], porteur: true },
          {
            involvements: ["personne_contact"],
            personne: {
              last_name: "Leroy",
              first_names: null,
              email: null,
              address: null,
              phone: null,
              role: null,
            },
          },
        ],
      ],
      [kept.id as DossierId, [{ involvements: ["deposant"], porteur: true }]],
    ]),
    db,
  );
  expect(await count(db, "personne_physique")).toBe(3);

  await deleteDossierByDSNumber([910101], db);

  expect(await db("personne_physique").pluck("last_name")).toEqual(["Durand"]);
  expect(await acteursOf(kept.id)).toHaveLength(1);
});
