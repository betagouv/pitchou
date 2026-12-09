import type { Knex } from "knex";

// Onagre groups several demandes under one projet, each a dossier in Pitchou.
// A dossier can now belong to a project shared with other dossiers.

export async function up(db: Knex) {
  await db.raw(`
    CREATE TABLE dossier_projet (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL CHECK (name ~ '[^[:space:]]')
    );
    COMMENT ON TABLE dossier_projet IS 'Project grouping one or several dossiers.';
    CREATE TABLE dossier_demande (
      dossier integer PRIMARY KEY REFERENCES dossier(id) ON DELETE CASCADE,
      projet uuid NOT NULL REFERENCES dossier_projet(id) ON DELETE RESTRICT,
      label text NOT NULL CHECK (label ~ '[^[:space:]]')
    );
    COMMENT ON TABLE dossier_demande IS 'Links a dossier to its project. A project can hold several dossiers; a dossier belongs to at most one project. A dossier without a project has no row.';
    CREATE INDEX ON dossier_demande (projet);
  `);
}

export async function down(db: Knex) {
  if (await db("dossier_projet").first())
    throw new Error("Cannot roll back while dossiers are grouped into projects");
  await db.raw("DROP TABLE dossier_demande; DROP TABLE dossier_projet;");
}
