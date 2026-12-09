import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.raw(`
    CREATE TABLE dossier_projet (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL CHECK (length(trim(name)) > 0)
    );
    COMMENT ON TABLE dossier_projet IS 'Project grouping one or several dossiers.';
    CREATE TABLE dossier_demande (
      dossier integer PRIMARY KEY REFERENCES dossier(id) ON DELETE CASCADE,
      projet uuid NOT NULL REFERENCES dossier_projet(id) ON DELETE RESTRICT,
      label text NOT NULL CHECK (length(trim(label)) > 0)
    );
    COMMENT ON TABLE dossier_demande IS 'Links a dossier to its project. A project can hold several dossiers; a dossier belongs to at most one project. A single dossier has no row until another dossier joins its project.';
    CREATE INDEX ON dossier_demande (projet);
  `);
}

export async function down(db: Knex) {
  await db.raw("DROP TABLE dossier_demande; DROP TABLE dossier_projet;");
}
