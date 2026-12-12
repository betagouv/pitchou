import { expect, test } from "vitest";
import {
  up,
  down,
} from "../../../../libs/database/migrations/20261202120000_onagre-dossier-note.ts";
import { createDossier } from "../factories/dossier.ts";
import { disposableAccessDatabase } from "../helpers/disposableAccessDatabase.ts";

test("Onagre dossier notes block the rollback that would drop them", async () => {
  const fixture = await disposableAccessDatabase();
  const { db } = fixture;
  try {
    const dossier = await createDossier(db);
    await db("onagre_dossier_note").insert({
      dossier: dossier.id,
      kind: "demande_creator",
      source_key: "test:creator",
      content: "Onagre · Créateur de la demande",
    });

    await expect(db.transaction(down)).rejects.toThrow("Onagre dossier notes exist");
    expect(await db("onagre_dossier_note").pluck("source_key")).toEqual(["test:creator"]);

    await db("onagre_dossier_note").delete();
    await db.transaction(down);
    expect(await db.schema.hasTable("onagre_dossier_note")).toBe(false);
    await db.transaction(up);
    expect(await db.schema.hasTable("onagre_dossier_note")).toBe(true);
  } finally {
    await fixture.close();
  }
}, 60_000);
