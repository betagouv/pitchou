import type { Knex } from "knex";

export async function up(knex: Knex) {
  await knex.raw("ALTER TABLE impact_espece ALTER COLUMN source_file DROP NOT NULL");
}

export async function down(knex: Knex) {
  if (await knex("impact_espece").whereNull("source_file").first())
    throw new Error("Cannot require a source file while impacts without one exist");
  await knex.raw("ALTER TABLE impact_espece ALTER COLUMN source_file SET NOT NULL");
}
