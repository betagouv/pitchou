import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.schema.alterTable("external_api_request", (table) => {
    table.jsonb("query");
  });
}

export async function down(db: Knex) {
  await db.schema.alterTable("external_api_request", (table) => {
    table.dropColumn("query");
  });
}
