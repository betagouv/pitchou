import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";

import type { Knex } from "knex";

import { directDatabaseConnection } from "../database.ts";
import { addFile, deleteFile, getFile } from "./file.ts";
import { deleteObject, fileKey, getObject, putObject } from "../objectStorage.ts";

import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type File from "@pitchou/types/database/public/File.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";

/**
 * Builds a deduplication key for a file description.
 * Does not use created_at because DS modifies it whenever a new file is added to the same field.
 */
export function makeFichierHash(fichier: Partial<File>): string {
  return JSON.stringify([fichier.name, fichier.media_type, fichier.demarche_numerique_checksum]);
}

/**
 * Finds existing file records that match the given descriptions (used for deduplication during DS sync).
 */
export function findExistingFichiers(
  fichierDescriptions: Pick<File, "name" | "media_type" | "demarche_numerique_checksum">[],
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<Pick<File, "id" | "name" | "media_type" | "demarche_numerique_checksum" | "size">[]> {
  return databaseConnection("file")
    .select(["id", "demarche_numerique_checksum", "name", "media_type", "size"])
    .whereIn(
      ["demarche_numerique_checksum", "name", "media_type"],
      // SQL tuple equality never matches NULL, so omit those candidates.
      fichierDescriptions.flatMap(({ demarche_numerique_checksum, name, media_type }) =>
        demarche_numerique_checksum !== null && media_type !== null
          ? [[demarche_numerique_checksum, name, media_type]]
          : [],
      ),
    );
}

async function discardStoredObject(key: string): Promise<void> {
  try {
    await deleteObject(key, AbortSignal.timeout(10_000));
  } catch {
    console.error("Échec de la suppression d’un fichier dans le stockage.");
  }
}

/**
 * Uploads a file to S3 and inserts its metadata into the `file` table.
 *
 * The server generates a fresh key for each attempt. A failed PUT may have
 * reached storage, so try to remove that key on a write or insert failure.
 */
export async function storeNewFichier(
  fichier: {
    name: string;
    content: Buffer;
    media_type: string | null;
    demarche_numerique_checksum?: string | null;
    demarche_numerique_created_at?: Date | null;
  },
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<Partial<File> & Pick<File, "id">> {
  const { name, content, media_type, demarche_numerique_checksum, demarche_numerique_created_at } =
    fichier;
  const fileId = randomUUID() as FileId;
  const key = fileKey(fileId);

  try {
    await putObject(key, content, media_type);
    const stored = await addFile(
      {
        id: fileId,
        name,
        media_type,
        size: String(content.byteLength),
        demarche_numerique_checksum,
        demarche_numerique_created_at,
      },
      databaseConnection,
    );
    if (!stored.id) throw new Error("Identifiant du fichier stocké absent");
    return { ...stored, id: stored.id };
  } catch (err) {
    await discardStoredObject(key);
    throw err;
  }
}

/**
 * Returns the content of a file from S3.
 * `body` is a Node.js Readable stream.
 */
export async function loadFichierContent(
  fileId: FileId,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<{
  name: string;
  media_type: string | null;
  body: Readable;
  size?: number;
} | null> {
  const file = await getFile(fileId, databaseConnection);
  return file ? loadStoredFichier(file) : null;
}

export async function loadStoredFichier(file: Pick<File, "id" | "name" | "media_type">) {
  const s3 = await getObject(fileKey(file.id));
  return {
    name: file.name,
    media_type: file.media_type,
    body: s3.body,
    size: s3.contentLength,
  };
}

// All tables/columns that can reference a file (FK -> file.id).
// Centralised here so deleteFichiersWithoutOtherReferences stays exhaustive.
const FILE_REFERENCES = [
  { table: "edge_dossier__fichier_pieces_jointes_petitionnaire", column: "fichier" },
  { table: "dossier", column: "especes_impactees" },
  { table: "impact_espece", column: "source_file" },
  { table: "decision_administrative", column: "fichier" },
  { table: "avis_expert", column: "saisine_fichier" },
  { table: "avis_expert", column: "avis_fichier" },
  { table: "other_attachment", column: "fichier" },
];

/** Capture candidates before the dossier deletion cascades to its file links. */
export async function collectDossierFichierIds(dossierIds: DossierId[], trx: Knex.Transaction) {
  const ids = new Set<FileId>();
  for (const { table, column } of FILE_REFERENCES) {
    const rows = await trx(table)
      .distinct(column)
      .whereIn(table === "dossier" ? "id" : "dossier", dossierIds)
      .whereNotNull(column);
    for (const row of rows) ids.add(row[column]);
  }
  return [...ids];
}

const transactionCommits = new WeakMap<Knex.Transaction, Promise<boolean>>();

function transactionCommitted(transaction: Knex.Transaction): Promise<boolean> {
  const existing = transactionCommits.get(transaction);
  if (existing) return existing;

  let lastQuery = "";
  let queryFailed = false;
  const onQuery = ({ sql }: { sql: string }) => {
    lastQuery = sql;
    // Knex forwards nested errors to the parent. Rolling back the child restores
    // the parent transaction. If the rollback itself fails, onError runs again.
    if (/^ROLLBACK TO SAVEPOINT trx\d+$/u.test(sql)) queryFailed = false;
  };
  const onError = () => {
    queryFailed = true;
  };
  transaction.on("query", onQuery);
  transaction.on("query-error", onError);
  // Knex also resolves executionPromise on an explicit rollback without an error.
  // An unrecovered query error can make PostgreSQL turn COMMIT into ROLLBACK.
  const completed = transaction.executionPromise
    .then(
      () => !queryFailed && /^(COMMIT;|RELEASE SAVEPOINT \w+;)$/u.test(lastQuery),
      () => false,
    )
    .finally(() => {
      transaction.removeListener("query", onQuery);
      transaction.removeListener("query-error", onError);
    });
  const committed = transaction.parentTransaction
    ? Promise.all([completed, transactionCommitted(transaction.parentTransaction)]).then(
        (results) => results.every(Boolean),
      )
    : completed;
  transactionCommits.set(transaction, committed);
  return committed;
}

async function deleteUnreferencedRows(fileIds: FileId[], trx: Knex.Transaction) {
  // Foreign key writes hold a key-share lock. Wait for them before checking links,
  // then prevent new links until deletion commits. Lock batches in a stable order.
  // A batch of deleted dossiers can exceed PostgreSQL's parameter limit with one bind per file.
  await trx("file")
    .select("id")
    .whereRaw("id = ANY(?::uuid[])", [fileIds])
    .orderBy("id")
    .forUpdate();

  // Failed Admin uploads can leave an S3 object after its metadata rolled back.
  const unreferenced = new Set(fileIds);
  for (const { table, column } of FILE_REFERENCES) {
    const rows = await trx(table)
      .distinct(column)
      .whereRaw("?? = ANY(?::uuid[])", [column, fileIds]);
    for (const row of rows) unreferenced.delete(row[column]);
  }
  for (const id of unreferenced) await deleteFile(id, trx);
  return [...unreferenced];
}

/** S3 cleanup runs only after the transaction and all its parents commit. */
export async function deleteFichiersWithoutOtherReferences(
  fileIds: FileId[],
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<FileId[]> {
  if (fileIds.length === 0) return [];
  const toDelete = databaseConnection.isTransaction
    ? await deleteUnreferencedRows(fileIds, databaseConnection as Knex.Transaction)
    : await databaseConnection.transaction((trx) => deleteUnreferencedRows(fileIds, trx));

  const deleteObjects = async () => {
    for (const fileId of toDelete) await discardStoredObject(fileKey(fileId));
  };
  if (toDelete.length > 0 && databaseConnection.isTransaction) {
    void transactionCommitted(databaseConnection as Knex.Transaction).then((committed) => {
      if (committed) return deleteObjects();
    });
  } else {
    await deleteObjects();
  }

  return toDelete;
}
