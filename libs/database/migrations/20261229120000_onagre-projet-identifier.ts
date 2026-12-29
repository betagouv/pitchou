import type { Knex } from "knex";

// Not unique: Onagre gave the same code to several projets.
export async function up(db: Knex) {
  await db.schema.alterTable("projet", (table) =>
    table
      .text("onagre_projet_identifier")
      .comment("Projet identifier in ONAGRE. Null when the projet does not come from Onagre."),
  );
}

export async function down(db: Knex) {
  await db.schema.alterTable("projet", (table) => table.dropColumn("onagre_projet_identifier"));
}
