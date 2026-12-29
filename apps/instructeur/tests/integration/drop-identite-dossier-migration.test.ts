import type { Knex } from "knex";
import { expect, test } from "vitest";

import { up as fillActeursFromIdentites } from "../../../../libs/database/migrations/20261021120000_fill-dossier-acteur-from-identite-dossier.ts";
import {
  down,
  up,
} from "../../../../libs/database/migrations/20261229140000_drop-identite-dossier.ts";
import { savePorteursDeProjetAndActeurs } from "@pitchou/server/database/dossier_acteur.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import { createDossier } from "../factories/dossier.ts";
import { count, physique } from "../factories/porteurDeProjet.ts";
import { disposableAccessDatabase } from "../helpers/disposableAccessDatabase.ts";

function identite(dossier: number, type: string, last_name: string) {
  return { dossier, type, last_name, first_names: "", email: null, phone: null, role: null };
}

function acteursOf(db: Knex, dossier: number) {
  return db("dossier_acteur")
    .join("personne_physique", "personne_physique.id", "dossier_acteur.personne_physique")
    .select("involvement", "personne_physique", "last_name", "first_names")
    .where({ dossier })
    .orderBy("involvement");
}

test("identite_dossier is dropped, and its rollback recreates it empty with its constraints", async () => {
  const fixture = await disposableAccessDatabase();
  const { db } = fixture;
  try {
    expect(await db.schema.hasTable("identite_dossier")).toBe(false);

    await db.transaction(down);
    expect(await count(db, "identite_dossier")).toBe(0);
    const { id } = await createDossier(db);
    await db("identite_dossier").insert(identite(id, "demandeur", "Petit"));
    await expect(
      db("identite_dossier").insert(identite(id, "demandeur", "Martin")),
    ).rejects.toThrow("identite_dossier_dossier_type_unique");
    await db("dossier").where({ id }).delete();
    expect(await count(db, "identite_dossier")).toBe(0);

    await db.transaction(up);
    expect(await db.schema.hasTable("identite_dossier")).toBe(false);
  } finally {
    await fixture.close();
  }
}, 60_000);

test("the migration fills the acteurs of the dossiers not coming from Démarche Numérique", async () => {
  const fixture = await disposableAccessDatabase();
  const { db } = fixture;
  try {
    await db.transaction(down);
    const withMandataire = await createDossier(db, { source: "pitchou" });
    const withPorteur = await createDossier(db, { source: "pitchou" });
    const fromDN = await createDossier(db);
    await savePorteursDeProjetAndActeurs(
      new Map([[withPorteur.id as DossierId, physique("Martin")]]),
      new Map(),
      db,
    );
    await db("identite_dossier").insert([
      identite(withMandataire.id, "demandeur", "Petit"),
      identite(withMandataire.id, "mandataire", "Dupont"),
      identite(withMandataire.id, "representant", "Leroy"),
      identite(withPorteur.id, "demandeur", "Martin"),
      identite(fromDN.id, "mandataire", "Durand"),
    ]);

    await fillActeursFromIdentites(db);

    const rows = await acteursOf(db, withMandataire.id);
    expect(rows).toMatchObject([
      { involvement: "deposant", last_name: "Dupont", first_names: null },
      { involvement: "mandataire", last_name: "Dupont" },
      { involvement: "personne_contact", last_name: "Leroy" },
    ]);
    expect(rows[0].personne_physique).toBe(rows[1].personne_physique);
    const [{ personne_physique: porteur }] =
      await db("porteur_de_projet").select("personne_physique");
    expect(await acteursOf(db, withPorteur.id)).toEqual([
      {
        involvement: "deposant",
        personne_physique: porteur,
        last_name: "Martin",
        first_names: "Camille",
      },
    ]);
    expect(await acteursOf(db, fromDN.id)).toEqual([]);

    await fillActeursFromIdentites(db);
    expect(await count(db, "dossier_acteur")).toBe(4);
  } finally {
    await fixture.close();
  }
}, 60_000);
