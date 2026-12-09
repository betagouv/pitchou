import type { Knex } from "knex";

export async function up(db: Knex): Promise<void> {
  await db.schema.alterTable("impact_espece", (table) =>
    table
      .text("onagre_activity")
      .comment(
        "Label of the original Onagre activity of this impact, set by the Onagre import. Needed to correct impact types after release.",
      ),
  );
}

export async function down(db: Knex): Promise<void> {
  await db.schema.alterTable("impact_espece", (table) => table.dropColumn("onagre_activity"));
}
