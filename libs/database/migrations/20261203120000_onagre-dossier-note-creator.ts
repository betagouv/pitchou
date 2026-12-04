import type { Knex } from "knex";

// Admin Onagre notes also name the Onagre actor who created the demande.
export async function up(db: Knex): Promise<void> {
  await db.raw(`
    ALTER TABLE onagre_dossier_note DROP CONSTRAINT onagre_dossier_note_kind_check;
    ALTER TABLE onagre_dossier_note
      ADD CONSTRAINT onagre_dossier_note_kind_check
      CHECK (kind IN ('species_precision', 'demande_creator'));
  `);
}

export async function down(db: Knex): Promise<void> {
  await db.raw(`
    DELETE FROM onagre_dossier_note WHERE kind = 'demande_creator';
    ALTER TABLE onagre_dossier_note DROP CONSTRAINT onagre_dossier_note_kind_check;
    ALTER TABLE onagre_dossier_note
      ADD CONSTRAINT onagre_dossier_note_kind_check CHECK (kind IN ('species_precision'));
  `);
}
