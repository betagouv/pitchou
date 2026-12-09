import type { Knex } from "knex";

// Many Onagre porteurs are organisations whose SIRET cannot be verified.
// They become a third kind of porteur, kept per dossier; integer ids follow personne_physique and personne_morale.

export async function up(knex: Knex) {
  await knex.schema.createTable("personne_morale_sans_siret", (table) => {
    table.comment(
      "Per-dossier personne morale whose SIRET is unknown. Never merged by name or SIREN.",
    );
    table.increments("id");
    table.text("name").notNullable();
    table.text("address");
    table.string("siren", 9);
    table.check("name ~ '[^[:space:]]'", [], "personne_morale_sans_siret_name_check");
    table.check(
      "siren IS NULL OR siren ~ '^[0-9]{9}$'",
      [],
      "personne_morale_sans_siret_siren_check",
    );
  });
  await knex.schema.alterTable("porteur_de_projet", (table) => {
    table
      .integer("personne_morale_sans_siret")
      .index()
      .comment(
        "Porteur that is a personne morale without a known SIRET, alongside personne physique and personne morale.",
      );
    table
      .foreign("personne_morale_sans_siret")
      .references("id")
      .inTable("personne_morale_sans_siret")
      .onDelete("RESTRICT");
    table.dropChecks("porteur_de_projet_check");
    table.check(
      "num_nonnulls(personne_physique, personne_morale, personne_morale_sans_siret) = 1",
      [],
      "porteur_de_projet_check",
    );
  });
}

export async function down(knex: Knex) {
  // The old schema cannot represent a personne morale without SIRET. Refuse to discard dossier data.
  const existing = await knex("porteur_de_projet")
    .whereNotNull("personne_morale_sans_siret")
    .first();
  if (existing) throw new Error("Cannot roll back while porteurs have no SIRET");
  await knex.schema.alterTable("porteur_de_projet", (table) => {
    table.dropChecks("porteur_de_projet_check");
    table.dropColumn("personne_morale_sans_siret");
    table.check(
      "num_nonnulls(personne_physique, personne_morale) = 1",
      [],
      "porteur_de_projet_check",
    );
  });
  await knex.schema.dropTable("personne_morale_sans_siret");
}
