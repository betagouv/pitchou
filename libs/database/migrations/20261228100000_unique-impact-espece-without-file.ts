import type { Knex } from "knex";

// Keep imports writable during the build. PostgreSQL requires CONCURRENTLY outside a transaction.
export const config = { transaction: false };

const indexName = "impact_espece_unique_without_file";
// onagre_activity is left out: several Onagre activities can describe the same Pitchou impact.
const columns = [
  "dossier",
  "cd_ref",
  "classification",
  "impact_type",
  "impact_methode",
  "impact_moyen_de_poursuite",
  "nombre_individus",
  "nids",
  "oeufs",
  "surface_habitat_detruit",
];

export async function up(db: Knex) {
  // An interrupted or failed concurrent build leaves an invalid index that must be rebuilt.
  const existing = await db("pg_index")
    .whereRaw("indexrelid = to_regclass(?) AND indrelid = 'impact_espece'::regclass", [indexName])
    .first("indisvalid");
  if (existing?.indisvalid) return;
  if (existing) await down(db);

  const duplicates = db("impact_espece")
    .whereNull("source_file")
    .groupBy(columns)
    .havingRaw("count(*) > 1")
    .select("dossier", db.raw("count(*) - 1 AS extra"));
  const { extra, dossiers } = await db
    .from(duplicates.as("duplicates"))
    .first(
      db.raw("coalesce(sum(extra), 0)::int AS extra"),
      db.raw("count(DISTINCT dossier)::int AS dossiers"),
    );
  if (extra > 0)
    throw new Error(
      `Cannot make impact_espece unique: ${extra} duplicate rows without a source file remain in ${dossiers} dossiers. Delete them first.`,
    );

  // Rows parsed from a species file are left out: they mirror the file, repeated lines included.
  await db.raw(
    `CREATE UNIQUE INDEX CONCURRENTLY ?? ON impact_espece (${columns.map(() => "??").join(", ")})
     NULLS NOT DISTINCT WHERE source_file IS NULL`,
    [indexName, ...columns],
  );
}

export async function down(db: Knex) {
  await db.raw("DROP INDEX CONCURRENTLY IF EXISTS ??", [indexName]);
}
