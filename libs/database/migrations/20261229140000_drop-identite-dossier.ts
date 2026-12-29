import type { Knex } from "knex";

/** dossier_acteur replaces identite_dossier (ADR-0003). */
export async function up(knex: Knex) {
  await knex.schema.dropTable("identite_dossier");
}

/**
 * Recreates the table empty: the dropped identities are not restored.
 * Do not roll back past 20261021120000: its down deletes acteurs that can no longer be refilled.
 */
export async function down(knex: Knex) {
  await knex.schema.createTable("identite_dossier", (table) => {
    table.increments("id").primary();
    table
      .integer("dossier")
      .notNullable()
      .index()
      .references("id")
      .inTable("dossier")
      .onDelete("CASCADE");
    table
      .string("type")
      .notNullable()
      .comment("Identity type: 'demandeur', 'mandataire' or 'representant'");
    table.string("last_name");
    table.string("first_names");
    table.string("email");
    table.string("phone").comment("Only filled for the 'representant' type");
    table
      .string("role")
      .comment("Position within the personne morale, only filled for the 'representant' type");
    table.unique(["dossier", "type"]);
  });
}
