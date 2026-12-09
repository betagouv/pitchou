import type { Knex } from "knex";

// Onagre impact types were mapped from activity labels; keeping the original label
// lets the team correct an impact type after the import.
// Onagre provides no species spreadsheet, so imported impacts have no source file.
export async function up(db: Knex) {
  await db.schema.alterTable("impact_espece", (table) =>
    table
      .text("onagre_activity")
      .comment(
        "Label of the original Onagre activity of this impact, set by the Onagre import. Needed to correct impact types after release.",
      ),
  );
  await db.raw(`
    ALTER TABLE impact_espece ALTER COLUMN source_file DROP NOT NULL;
    COMMENT ON COLUMN impact_espece.source_file IS 'The file this row was parsed from. Null for impacts imported from Onagre, which has no species file.';
  `);
}

export async function down(db: Knex) {
  if (await db("impact_espece").whereNull("source_file").first())
    throw new Error("Cannot require a source file while impacts without one exist");
  await db.raw(
    "ALTER TABLE impact_espece ALTER COLUMN source_file SET NOT NULL; COMMENT ON COLUMN impact_espece.source_file IS 'The file this row was parsed from.'",
  );
  await db.schema.alterTable("impact_espece", (table) => table.dropColumn("onagre_activity"));
}
