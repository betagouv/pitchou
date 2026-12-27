import type { Knex } from "knex";

const tableName = "demarche_numerique_synchronization_state";

export async function up(db: Knex) {
  await db.schema.createTable(tableName, (table) => {
    table.integer("demarche_number").primary();
    table.timestamp("scheduled_checkpoint", { useTz: true }).notNullable();
  });
  await db(tableName).insert({
    demarche_number: 88444,
    scheduled_checkpoint: db.raw("CURRENT_TIMESTAMP - INTERVAL '12 hours'"),
  });
}

export async function down(db: Knex) {
  await db.schema.dropTable(tableName);
}
