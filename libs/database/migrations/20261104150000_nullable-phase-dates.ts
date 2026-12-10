import type { Knex } from "knex";

// Name Knex generated when the table was still called évènement_phase_dossier.
const constraint = "évènement_phase_dossier_dossier_phase_horodatage_unique";

// Onagre phases often have no reliable date, so "timestamp" becomes nullable.
// recorded_at keeps a stable order for those undated events: the order in which they were written.
// clock_timestamp(), unlike now(), differs between rows written in the same transaction. It is
// only set once the column exists: adding a column with a volatile default rewrites the table.
export async function up(knex: Knex) {
  await knex.schema.alterTable("evenement_phase_dossier", (table) => {
    table
      .timestamp("recorded_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now())
      .comment(
        "When the event was recorded. Orders phases whose date is unknown, since timestamp can be null.",
      );
  });
  await knex.raw(
    "ALTER TABLE evenement_phase_dossier ALTER COLUMN recorded_at SET DEFAULT clock_timestamp()",
  );
  await knex.raw('ALTER TABLE evenement_phase_dossier ALTER COLUMN "timestamp" DROP NOT NULL');
  await knex.raw("ALTER TABLE evenement_phase_dossier DROP CONSTRAINT ??", [constraint]);
  await knex.raw(
    'ALTER TABLE evenement_phase_dossier ADD CONSTRAINT ?? UNIQUE NULLS NOT DISTINCT (dossier, phase, "timestamp")',
    [constraint],
  );
}

export async function down(knex: Knex) {
  if (await knex("evenement_phase_dossier").whereNull("timestamp").first())
    throw new Error("Cannot require phase dates while undated events exist");
  await knex.raw("ALTER TABLE evenement_phase_dossier DROP CONSTRAINT ??", [constraint]);
  await knex.raw(
    'ALTER TABLE evenement_phase_dossier ADD CONSTRAINT ?? UNIQUE (dossier, phase, "timestamp")',
    [constraint],
  );
  await knex.raw('ALTER TABLE evenement_phase_dossier ALTER COLUMN "timestamp" SET NOT NULL');
  await knex.schema.alterTable("evenement_phase_dossier", (table) =>
    table.dropColumn("recorded_at"),
  );
}
