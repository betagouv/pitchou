import type { Knex } from "knex";

// Some Onagre information has no place in Pitchou but helps administrators check imported dossiers:
// species and impact details the mapping could not keep, and the Onagre account that created the
// demande, which is not a Pitchou user. It is kept apart from instructor comments.
export async function up(db: Knex) {
  await db.schema.createTable("onagre_dossier_note", (table) => {
    table.comment(
      "Onagre notes visible to administrators only. Used to check dossiers during the Onagre import (end of 2026).",
    );
    table.uuid("id").primary().defaultTo(db.raw("gen_random_uuid()"));
    table
      .integer("dossier")
      .notNullable()
      .references("id")
      .inTable("dossier")
      .onDelete("CASCADE")
      .index();
    table.text("kind").notNullable();
    table.text("source_key").notNullable().unique();
    table.text("content").notNullable();
    table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp("updated_at", { useTz: true });
    table.check(
      "kind IN ('species_precision', 'demande_creator')",
      [],
      "onagre_dossier_note_kind_check",
    );
  });
  await db.raw(`
    CREATE FUNCTION onagre_dossier_note_touch() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      NEW.updated_at = now();
      RETURN NEW;
    END $$;
    CREATE TRIGGER onagre_dossier_note_touch BEFORE UPDATE ON onagre_dossier_note
      FOR EACH ROW EXECUTE FUNCTION onagre_dossier_note_touch();
  `);
}

export async function down(db: Knex) {
  await db.schema.dropTable("onagre_dossier_note");
  await db.raw("DROP FUNCTION IF EXISTS onagre_dossier_note_touch()");
}
