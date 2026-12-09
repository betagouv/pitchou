import type { Knex } from "knex";

// Removes the demande state history installed by 20261103120000_dossier-demandes.
// Files that only historical states still referenced are left in place.
export async function up(db: Knex) {
  await db.raw(`
    DROP TABLE demande_revision_pending, demande_revision_file, demande_revision;
    -- CASCADE drops the queue_demande_revision trigger installed on every source table.
    DROP FUNCTION queue_demande_revision() CASCADE;
    DROP FUNCTION flush_demande_revision();
    DROP FUNCTION protect_demande_revision();
    DROP FUNCTION record_demande_revision(integer);
    DROP FUNCTION demande_state(integer);
    DROP FUNCTION demande_files(integer);
  `);
}

export async function down() {
  throw new Error("Restore a pre-migration backup with the matching application version.");
}
