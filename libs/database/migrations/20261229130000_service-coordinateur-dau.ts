import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.schema.alterTable("dossier", (table) =>
    table
      .text("service_coordinateur_dau")
      .comment(
        "State service coordinating the Demande d'Autorisation Unique (DAU) to which the derogation request is attached.",
      ),
  );
}

export async function down(db: Knex) {
  await db.schema.alterTable("dossier", (table) => table.dropColumn("service_coordinateur_dau"));
}
