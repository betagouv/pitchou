import type { Knex } from "knex";

// Onagre projects the import refused because they look like existing Pitchou dossiers. The admin
// records, per Onagre demande, the dossier it duplicates or that it has no duplicate. Nothing here
// changes a dossier: the technical team reads the decisions before any later import.
export async function up(db: Knex) {
  await db.schema.createTable("onagre_rapprochement_projet", (table) => {
    table.comment("Onagre project not imported because of look-alike Pitchou dossiers.");
    table.text("onagre_projet_id").primary();
    table.text("nom").notNullable();
    table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(db.fn.now());
  });
  await db.schema.createTable("onagre_rapprochement_demande", (table) => {
    table.comment(
      "Onagre demande of a project to reconcile, with the admin decision: the dossier it duplicates (liee) or no duplicate (pas_de_doublon).",
    );
    table.text("onagre_demande_id").primary();
    table
      .text("onagre_projet_id")
      .notNullable()
      .references("onagre_projet_id")
      .inTable("onagre_rapprochement_projet")
      .onDelete("CASCADE")
      .index();
    table.text("reference");
    table.date("date_depot");
    table.text("statut").notNullable().defaultTo("a_examiner");
    // A deleted dossier leaves the decision without its dossier: it must be reviewed again.
    table.integer("dossier_lie").references("id").inTable("dossier").onDelete("SET NULL");
    table.integer("decide_par").references("id").inTable("auth_user").onDelete("SET NULL");
    table.timestamp("decide_le", { useTz: true });
    table.check(
      "statut IN ('a_examiner', 'liee', 'pas_de_doublon')",
      [],
      "onagre_rapprochement_demande_statut_check",
    );
    table.check(
      "dossier_lie IS NULL OR statut = 'liee'",
      [],
      "onagre_rapprochement_demande_dossier_lie_check",
    );
  });
  await db.schema.createTable("onagre_rapprochement_candidat", (table) => {
    table.comment(
      "Pitchou dossier that looks like an Onagre project to reconcile, with the reasons of the match.",
    );
    table
      .text("onagre_projet_id")
      .notNullable()
      .references("onagre_projet_id")
      .inTable("onagre_rapprochement_projet")
      .onDelete("CASCADE");
    table
      .integer("dossier")
      .notNullable()
      .references("id")
      .inTable("dossier")
      .onDelete("CASCADE")
      .index();
    table.specificType("raisons", "text[]").notNullable();
    // Empty when the match concerns the whole project (name or project reference).
    table.specificType("onagre_demande_ids", "text[]").notNullable().defaultTo("{}");
    table.primary(["onagre_projet_id", "dossier"]);
  });
}

export async function down(db: Knex) {
  if (await db("onagre_rapprochement_projet").first())
    throw new Error("Cannot roll back while Onagre projects to reconcile exist");
  await db.schema.dropTable("onagre_rapprochement_candidat");
  await db.schema.dropTable("onagre_rapprochement_demande");
  await db.schema.dropTable("onagre_rapprochement_projet");
}
