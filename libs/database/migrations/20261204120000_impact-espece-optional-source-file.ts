import type { Knex } from "knex";

// Mirrors demande_files from migrationSupport/demandeHistory/state.sql, which only applies on fresh installs.
const demandeFiles = (impactFilter: string) => `
CREATE OR REPLACE FUNCTION demande_files(target integer)
RETURNS TABLE(fichier uuid, relation text, expert text) LANGUAGE sql STABLE AS $$
  SELECT avis_fichier, 'avis', coalesce(expert, '') FROM avis_expert WHERE dossier = target AND avis_fichier IS NOT NULL
  UNION SELECT saisine_fichier, 'saisine', coalesce(expert, '') FROM avis_expert WHERE dossier = target AND saisine_fichier IS NOT NULL
  UNION SELECT fichier, 'decision-administrative', '' FROM decision_administrative WHERE dossier = target AND fichier IS NOT NULL
  UNION SELECT especes_impactees, 'especes-impactees', '' FROM dossier WHERE id = target AND especes_impactees IS NOT NULL
  UNION SELECT source_file, 'especes-impactees', '' FROM impact_espece WHERE dossier = target${impactFilter}
  UNION SELECT fichier, 'piece-jointe-petitionnaire', '' FROM edge_dossier__fichier_pieces_jointes_petitionnaire WHERE dossier = target
  UNION SELECT fichier, 'attachment-autre', '' FROM other_attachment WHERE dossier = target;
$$;`;

export async function up(knex: Knex) {
  await knex.raw("ALTER TABLE impact_espece ALTER COLUMN source_file DROP NOT NULL");
  await knex.raw(
    "COMMENT ON COLUMN impact_espece.source_file IS 'The file this row was parsed from. Null when the source provides no species file, as for Onagre imports.'",
  );
  await knex.raw(demandeFiles(" AND source_file IS NOT NULL"));
}

export async function down(knex: Knex) {
  if (await knex("impact_espece").whereNull("source_file").first())
    throw new Error("Cannot require a source file while impacts without one exist");
  await knex.raw("ALTER TABLE impact_espece ALTER COLUMN source_file SET NOT NULL");
  await knex.raw(demandeFiles(""));
  await knex.raw(
    "COMMENT ON COLUMN impact_espece.source_file IS 'The file this row was parsed from.'",
  );
}
