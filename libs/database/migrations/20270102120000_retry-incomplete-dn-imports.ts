import type { Knex } from "knex";

const tableName = "demarche_numerique_synchronization_state";

export async function up(db: Knex) {
  await db.schema.alterTable(tableName, (table) => {
    table.specificType("pending_dossier_numbers", "integer[]").notNullable().defaultTo("{}");
    table.jsonb("pending_initial_files").notNullable().defaultTo("{}");
  });
}

export async function down(db: Knex) {
  await db.schema.alterTable(tableName, (table) => {
    table.dropColumn("pending_dossier_numbers");
    table.dropColumn("pending_initial_files");
  });
}
