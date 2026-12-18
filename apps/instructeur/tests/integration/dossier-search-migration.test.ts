import { departements } from "@pitchou/common/departements.ts";
import { removeAccents } from "@pitchou/common/stringManipulation.ts";
import { expect, test } from "vitest";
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
