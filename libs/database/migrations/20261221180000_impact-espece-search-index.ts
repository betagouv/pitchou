import type { Knex } from "knex";

// Keep imports writable during the build. PostgreSQL requires CONCURRENTLY outside a transaction.
export const config = { transaction: false };

const indexName = "impact_espece_cd_ref_dossier_index";

export async function up(db: Knex) {
  // An interrupted concurrent build can leave an invalid index that IF NOT EXISTS would skip.
  const existing = await db("pg_index")
    .whereRaw("indexrelid = to_regclass(?) AND indrelid = 'impact_espece'::regclass", [indexName])
    .first("indisvalid");
  if (existing?.indisvalid) return;
  if (existing) await down(db);

  // Search starts with matching species and needs only the dossier for each impact.
  await db.raw("CREATE INDEX CONCURRENTLY ?? ON impact_espece (cd_ref, dossier)", [indexName]);
}

export async function down(db: Knex) {
  await db.raw("DROP INDEX CONCURRENTLY IF EXISTS ??", [indexName]);
}
