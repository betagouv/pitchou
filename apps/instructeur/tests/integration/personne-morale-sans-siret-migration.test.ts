import { expect, test } from "vitest";
import {
  up,
  down,
} from "../../../../libs/database/migrations/20261104160000_personnes-morales-sans-siret.ts";
import { createDossier } from "../factories/dossier.ts";
import { disposableAccessDatabase } from "../helpers/disposableAccessDatabase.ts";

const personneMorale = { name: "Commune de Tours", address: null, siren: null };

test("migration preserves existing porteurs and rollback refuses to discard personnes morales sans SIRET", async () => {
  const fixture = await disposableAccessDatabase("20261104160000");
  const { db } = fixture;
  try {
    const [{ id: personne }] = await db("personne_physique")
      .insert({ last_name: "Martin" })
      .returning("id");
    const [{ id: porteur }] = await db("porteur_de_projet")
      .insert({ personne_physique: personne })
      .returning("id");
    const dossier = await createDossier(db, { porteur_de_projet: porteur });
    await db.transaction(up);
    expect(await db("dossier").where({ id: dossier.id }).first("porteur_de_projet")).toEqual({
      porteur_de_projet: porteur,
    });
    const [{ id }] = await db("personne_morale_sans_siret").insert(personneMorale).returning("id");
    await db("porteur_de_projet").insert({ personne_morale_sans_siret: id });
    await expect(db.transaction(down)).rejects.toThrow("Cannot roll back");
    await db("porteur_de_projet").where({ personne_morale_sans_siret: id }).delete();
    await db.transaction(down);
    expect(await db.schema.hasTable("personne_morale_sans_siret")).toBe(false);
    expect(await db("porteur_de_projet").where({ id: porteur }).first("personne_physique")).toEqual(
      { personne_physique: personne },
    );
    await expect(db("porteur_de_projet").insert({})).rejects.toThrow(/porteur_de_projet_check/u);
    await db.transaction(up);
  } finally {
    await fixture.close();
  }
}, 60_000);

test("database requires a nonblank name and accepts only a nine digit SIREN", async () => {
  const fixture = await disposableAccessDatabase();
  const { db } = fixture;
  try {
    for (const changes of [
      { name: "" },
      { name: " \t\n" },
      { siren: "abcdefghi" },
      { siren: "12345678" },
    ]) {
      await expect(
        db("personne_morale_sans_siret").insert({ ...personneMorale, ...changes }),
      ).rejects.toThrow(/personne_morale_sans_siret_\w+_check/u);
    }
    await expect(
      db("personne_morale_sans_siret").insert({ ...personneMorale, name: null }),
    ).rejects.toThrow(/not-null constraint/u);
    await db("personne_morale_sans_siret").insert([
      personneMorale,
      { ...personneMorale, siren: "123456789" },
    ]);
    expect(await db("personne_morale_sans_siret")).toHaveLength(2);
  } finally {
    await fixture.close();
  }
}, 60_000);

test("a porteur requires exactly one valid reference among its three variants", async () => {
  const fixture = await disposableAccessDatabase();
  const { db } = fixture;
  try {
    const [{ id }] = await db("personne_morale_sans_siret").insert(personneMorale).returning("id");
    const [{ id: personne }] = await db("personne_physique")
      .insert({ last_name: "Martin" })
      .returning("id");
    const siret = "12345678900001";
    await db("entreprise").insert({ siret });
    for (const references of [
      {},
      { personne_physique: personne, personne_morale_sans_siret: id },
      { personne_morale: siret, personne_morale_sans_siret: id },
      { personne_physique: personne, personne_morale: siret, personne_morale_sans_siret: id },
    ]) {
      await expect(db("porteur_de_projet").insert(references)).rejects.toThrow(
        /porteur_de_projet_check/u,
      );
    }
    await expect(
      db("porteur_de_projet").insert({ personne_morale_sans_siret: id + 1 }),
    ).rejects.toThrow(/foreign key constraint/u);
    await db("porteur_de_projet").insert({ personne_morale_sans_siret: id });
    await expect(db("personne_morale_sans_siret").where({ id }).delete()).rejects.toThrow(
      /foreign key constraint/u,
    );
  } finally {
    await fixture.close();
  }
}, 60_000);
