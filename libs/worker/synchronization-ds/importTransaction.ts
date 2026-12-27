import type { Knex } from "knex";
import type { FileId } from "@pitchou/types/database/public/File.ts";
import { deleteObject, fileKey } from "@pitchou/server/objectStorage.ts";

const imports = new WeakMap<Knex, FileId[]>();

export function trackNewImport(transaction: Knex, id: FileId) {
  imports.get(transaction)?.push(id);
}

export async function runImportTransaction<T>(
  db: Knex,
  run: (transaction: Knex.Transaction) => Promise<T>,
): Promise<T> {
  const created: FileId[] = [];
  try {
    return await db.transaction(async (transaction) => {
      imports.set(transaction, created);
      try {
        const result = await run(transaction);
        // From here Knex may have sent COMMIT, even if its response never arrives.
        created.length = 0;
        return result;
      } finally {
        imports.delete(transaction);
      }
    });
  } catch (error) {
    // The import failed before commit. Release the database lock before contacting S3.
    for (const id of created) {
      try {
        await deleteObject(fileKey(id), AbortSignal.timeout(10_000));
      } catch {
        console.error("Échec du nettoyage d’un fichier après annulation de la synchronisation.");
      }
    }
    throw error;
  }
}
