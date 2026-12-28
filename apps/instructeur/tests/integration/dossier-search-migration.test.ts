import { departements } from "@pitchou/common/departements.ts";
import { removeAccents } from "@pitchou/common/stringManipulation.ts";
import { expect, test } from "vitest";
import {
  down,
  up,
} from "../../../../libs/database/migrations/20261221180000_impact-espece-search-index.ts";
import { disposableAccessDatabase } from "../helpers/disposableAccessDatabase.ts";

test("the search migration backfills existing dossiers and only extracts creator names", async () => {
  const fixture = await disposableAccessDatabase("20261217120000");
  const { db } = fixture;
  try {
    const [{ id }] = await db("dossier")
      .insert({
        name: "Éoliennes",
        source: "onagre",
        departments: JSON.stringify(["21", "974"]),
        communes: JSON.stringify({ name: "Ignored" }),
        regions: "null",
      })
      .returning("id");
    const content = "Nom : ### Maëlle - Ne pas utiliser\nEmail : private@example.org";
    await db("onagre_dossier_note").insert(
      ["demande_creator", "species_precision"].map((kind) => ({
        dossier: id,
        kind,
        source_key: kind,
        content,
      })),
    );

    await fixture.migrateToLatest();
    const row = await db("dossier").where({ id }).first("search_text");
    expect(row.search_text).toContain("eoliennes");
    expect(row.search_text).toContain("21 cote-d'or");
    expect(row.search_text).toContain("974 la reunion");
    expect(row.search_text).not.toContain("ignored");

    // A reference change needs a new migration for databases already in production.
    const [updated] = await db("dossier")
      .where({ id })
      .update({
        departments: JSON.stringify(departements.map(({ code }) => code)),
      })
      .returning("search_text");
    for (const { code, name } of departements)
      expect(updated.search_text).toContain(removeAccents(`${code} ${name}`).toLowerCase());

    const notes = await db("onagre_dossier_note").where({ dossier: id }).orderBy("kind");
    expect(notes.map((note) => note.creator_name)).toEqual(["Maëlle", null]);
    expect(notes.map((note) => note.content)).toEqual([content, content]);
  } finally {
    await fixture.close();
  }
}, 60_000);

test("species search recovers from an interrupted index build and keeps repeated impacts", async () => {
  const fixture = await disposableAccessDatabase("20261221180000");
  const { db } = fixture;
  const name = "impact_espece_cd_ref_dossier_index";
  const index = () =>
    db("pg_index")
      .whereRaw("indexrelid = to_regclass(?)", [name])
      .first("indisvalid", db.raw("pg_get_indexdef(indexrelid) as definition"));
  try {
    const [{ id }] = await db("dossier").insert({ source: "onagre" }).returning("id");
    const impact = { dossier: id, cd_ref: "12345", classification: "oiseau" };
    await db("impact_espece").insert([impact, impact]);

    // A failed unique build leaves the same invalid catalog entry as a cancelled build.
    await expect(
      db.raw("CREATE UNIQUE INDEX CONCURRENTLY ?? ON impact_espece (cd_ref, dossier)", [name]),
    ).rejects.toMatchObject({ code: "23505" });
    expect((await index()).indisvalid).toBe(false);

    // Later migrations refuse these repeated impacts, so only this one runs.
    await up(db);
    expect(await index()).toMatchObject({
      indisvalid: true,
      definition: expect.stringContaining("ON public.impact_espece USING btree (cd_ref, dossier)"),
    });
    await up(db);
    await down(db);
    expect(await index()).toBeUndefined();
    expect(await db("impact_espece").where(impact)).toHaveLength(2);
  } finally {
    await fixture.close();
  }
}, 60_000);
