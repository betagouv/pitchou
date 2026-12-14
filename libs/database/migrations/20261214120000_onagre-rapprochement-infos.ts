import type { Knex } from "knex";

// What the reconciliation page shows of an Onagre project and its demandes, read from the bundle:
// no contact details are kept.
export async function up(db: Knex) {
  await db.schema.alterTable("onagre_rapprochement_projet", (table) => {
    table.text("code_projet");
  });
  await db.schema.alterTable("onagre_rapprochement_demande", (table) => {
    table.jsonb("infos").notNullable().defaultTo(db.raw("'{}'::jsonb"));
  });
}

export async function down(db: Knex) {
  await db.schema.alterTable("onagre_rapprochement_demande", (table) => {
    table.dropColumn("infos");
  });
  await db.schema.alterTable("onagre_rapprochement_projet", (table) => {
    table.dropColumn("code_projet");
  });
}
