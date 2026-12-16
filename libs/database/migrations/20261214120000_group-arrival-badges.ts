import type { Knex } from "knex";

export async function up(knex: Knex) {
  await knex.schema.alterTable("notification", (table) => {
    table.timestamp("group_arrival_at", { useTz: true }).nullable();
  });
}

export async function down(knex: Knex) {
  await knex.schema.alterTable("notification", (table) => {
    table.dropColumn("group_arrival_at");
  });
}
