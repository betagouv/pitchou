import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.schema.alterTable("dossier", (table) =>
    table
      .text("onagre_projet_identifier")
      .comment(
        "Projet identifier in ONAGRE, shared by the dossiers of the same Onagre projet. Null when the dossier does not come from Onagre.",
      ),
  );
}

export async function down(db: Knex) {
  await db.schema.alterTable("dossier", (table) => table.dropColumn("onagre_projet_identifier"));
}
