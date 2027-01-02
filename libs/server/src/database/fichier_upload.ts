import type { Knex } from "knex";
import { randomUUID } from "node:crypto";
import { addAbortSignal } from "node:stream";
import pLimit from "p-limit";

import { directDatabaseConnection } from "../database.ts";
import { storeNewFichier } from "./fichier.ts";
import { addFile } from "./file.ts";
import { copyObject, deleteObject, fileKey, getObject, headObject } from "../objectStorage.ts";
import {
  getMaxUploadSizeBytes,
  onMissingUpload,
  isUploadId,
  UploadedFichierError,
} from "../upload.ts";

import type File from "@pitchou/types/database/public/File.ts";
import { pendingKey, type ScopedUpload } from "../pendingUpload.ts";

export { UploadedFichierError } from "../upload.ts";

/** Content types storage assigns on its own when the browser sent none. */
const DEFAULT_CONTENT_TYPES = new Set(["application/octet-stream", "binary/octet-stream"]);

// Check metadata separately so a slow lookup cannot use up the transfer deadline.
const STORAGE_CONTROL_TIMEOUT_MS = 10_000;
const STORAGE_TRANSFER_TIMEOUT_MS = 3 * 60 * 1000;

const uploadCopies = new WeakMap<Knex, string[]>();

async function discardCopy(key: string, signal: AbortSignal) {
  await deleteObject(key, signal).catch(() => {
    console.error("Échec du nettoyage de la copie d’un fichier.");
  });
}

/** Track only fresh copies made by this save, including files registered before a later error. */
export async function withUploadTransaction<T>(
  save: (trx: Knex.Transaction) => Promise<T>,
  runTransaction: (write: (trx: Knex.Transaction) => Promise<T>) => Promise<T> = (write) =>
    directDatabaseConnection.transaction(write),
): Promise<T> {
  const copies: string[] = [];
  try {
    return await runTransaction(async (trx) => {
      uploadCopies.set(trx, copies);
      try {
        const result = await save(trx);
        // Knex may send COMMIT once we return. A lost response must never delete saved files.
        copies.length = 0;
        return result;
      } finally {
        uploadCopies.delete(trx);
      }
    });
  } catch (error) {
    // After rollback, let other copies proceed if one deletion stalls. Bound the whole batch.
    const signal = AbortSignal.timeout(STORAGE_CONTROL_TIMEOUT_MS);
    await pLimit(2).map(copies, (key) => {
      if (!signal.aborted) return discardCopy(key, signal);
    });
    throw error;
  }
}

export type PendingUpload = { contentLength: number; contentType: string | null };

/**
 * Size and media type of an object the browser PUT under `pending/`, as
 * storage reports them. Fails when the browser never sent it or it is above
 * the size limit (the object is then discarded).
 */
export async function headPendingUpload(upload: ScopedUpload): Promise<PendingUpload> {
  const { id, name } = upload;
  if (!isUploadId(id)) {
    throw new UploadedFichierError(400, `Identifiant de fichier invalide : ${id}`);
  }
  const signal = AbortSignal.timeout(STORAGE_CONTROL_TIMEOUT_MS);
  const key = pendingKey(id, upload.scope);
  const head = await headObject(key, signal);
  if (!head) {
    throw new UploadedFichierError(
      400,
      `Le fichier ${name} n'a pas été reçu par le stockage. Veuillez le renvoyer.`,
    );
  }
  if (head.contentLength > getMaxUploadSizeBytes()) {
    await deleteObject(key, signal).catch(() => {});
    throw new UploadedFichierError(413, `Le fichier ${name} est trop volumineux.`);
  }
  return {
    contentLength: head.contentLength,
    contentType:
      head.contentType && !DEFAULT_CONTENT_TYPES.has(head.contentType) ? head.contentType : null,
  };
}

/** The bytes of a pending upload, for routes that must inspect a file before registering it. */
export async function loadPendingUploadContent(
  upload: ScopedUpload,
  maxBytes = Infinity,
): Promise<Buffer> {
  const pending = await headPendingUpload(upload);
  const limit = Math.min(maxBytes, getMaxUploadSizeBytes());
  function checkSize(size: number) {
    if (size > limit) {
      throw new UploadedFichierError(413, `Le fichier ${upload.name} est trop volumineux.`);
    }
  }
  checkSize(pending.contentLength);
  const signal = AbortSignal.timeout(STORAGE_TRANSFER_TIMEOUT_MS);
  const { body, contentLength } = await getObject(
    pendingKey(upload.id, upload.scope),
    signal,
  ).catch(onMissingUpload(upload.name));
  try {
    // The pending object can change between the metadata check and the download.
    if (contentLength !== undefined) checkSize(contentLength);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of addAbortSignal(signal, body)) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      checkSize(size);
      chunks.push(bytes);
    }
    return Buffer.concat(chunks, size);
  } finally {
    body.destroy();
  }
}

export type ValidatedUpload = {
  upload: ScopedUpload;
  bytes: Buffer;
  mediaType: string;
};

/** A signed URL can still replace the pending object after validation. Store the inspected bytes. */
export async function registerValidatedUpload(
  { upload, bytes, mediaType }: ValidatedUpload,
  databaseConnection: Knex.Transaction | Knex,
) {
  await headPendingUpload(upload);
  const file = await storeNewFichier(
    { name: upload.name, content: bytes, media_type: mediaType },
    databaseConnection,
  );
  uploadCopies.get(databaseConnection)?.push(fileKey(file.id));
  await discardPendingUpload(upload);
  return file;
}

/**
 * Registers an object the browser PUT under `pending/` through a signed URL:
 * copies it under `files/`, inserts the `file` row, then drops the pending object.
 *
 * Size and media type come from storage, not from the client; `mediaType`
 * overrides the latter when the route knows better. On copy or insert failure,
 * try to remove only the destination so the original upload can be retried.
 */
export async function registerUploadedFichier(
  upload: ScopedUpload,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
  options: { mediaType?: string } = {},
): Promise<Partial<File>> {
  const { name } = upload;
  const pending = await headPendingUpload(upload);
  // Never let a client-selected upload ID overwrite the bytes of an existing file.
  const id = randomUUID() as File["id"];
  const key = fileKey(id);

  let file: Partial<File>;
  try {
    // The browser upload has finished. Give each in-bucket copy its own deadline.
    const signal = AbortSignal.timeout(STORAGE_TRANSFER_TIMEOUT_MS);
    await copyObject(pendingKey(upload.id, upload.scope), key, signal).catch(onMissingUpload(name));
    file = await addFile(
      {
        id,
        name,
        media_type: options.mediaType ?? pending.contentType,
        size: String(pending.contentLength),
      },
      databaseConnection,
    );
  } catch (err) {
    // Storage may have completed the copy even if we never received its response.
    await discardCopy(key, AbortSignal.timeout(STORAGE_CONTROL_TIMEOUT_MS));
    throw err;
  }

  uploadCopies.get(databaseConnection)?.push(key);
  await discardPendingUpload(upload);
  return file;
}

async function discardPendingUpload(upload: ScopedUpload) {
  const signal = AbortSignal.timeout(STORAGE_CONTROL_TIMEOUT_MS);
  await deleteObject(pendingKey(upload.id, upload.scope), signal).catch(() => {
    console.error("Échec de la suppression du fichier en attente.");
  });
}
