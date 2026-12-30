import type { Knex } from "knex";
import type File from "@pitchou/types/database/public/File.ts";

import { directDatabaseConnection } from "../database.js";

export function addFile(
  f: Partial<File>,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<Partial<File>> {
  return databaseConnection("file")
    .insert(f)
    .returning([
      "id",
      "name",
      "media_type",
      "size",
      "demarche_numerique_checksum",
      "demarche_numerique_created_at",
    ])
    .then((rows) => rows[0] as Partial<File>);
}

export function getFile(
  id: File["id"],
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<File | undefined> {
  return databaseConnection("file").select("*").where("id", id).first();
}

export function deleteFile(
  id: File["id"],
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<number> {
  return databaseConnection("file").delete().where({ id });
}

/**
 * Finds existing file records that match the given descriptions (used for deduplication during DS sync).
 */
export function findExistingFichiers(
  candidates: Pick<File, "name" | "media_type" | "demarche_numerique_checksum">[],
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<Pick<File, "id" | "name" | "media_type" | "demarche_numerique_checksum" | "size">[]> {
  // SQL tuple equality never matches NULL. Keep all three arrays aligned for unnest.
  const checksums: string[] = [];
  const names: string[] = [];
  const types: string[] = [];
  for (const file of candidates) {
    if (file.demarche_numerique_checksum === null || file.media_type === null) continue;
    checksums.push(file.demarche_numerique_checksum);
    names.push(file.name);
    types.push(file.media_type);
  }
  if (names.length === 0) return Promise.resolve([]);
  return databaseConnection("file")
    .select(["id", "demarche_numerique_checksum", "name", "media_type", "size"])
    .whereRaw(
      `(demarche_numerique_checksum, name, media_type) IN
        (SELECT * FROM unnest(?::text[], ?::text[], ?::text[]))`,
      [checksums, names, types],
    );
}
