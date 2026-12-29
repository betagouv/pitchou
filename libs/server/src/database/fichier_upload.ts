import type { Knex } from "knex";
import { randomUUID } from "node:crypto";
import { addAbortSignal } from "node:stream";

import { directDatabaseConnection } from "../database.ts";
import { storeNewFichier } from "./fichier.ts";
import { addFile } from "./file.ts";
import {
  copyObject,
  deleteObject,
  fileKey,
  getObject,
  headObject,
  pendingKey,
} from "../objectStorage.ts";
import {
  getMaxUploadSizeBytes,
  onMissingUpload,
  isUploadId,
  UploadedFichierError,
} from "../upload.ts";

import type File from "@pitchou/types/database/public/File.ts";
import type { UploadedFichier } from "@pitchou/types/API_Pitchou.ts";

export { UploadedFichierError } from "../upload.ts";

/** Content types storage assigns on its own when the browser sent none. */
const DEFAULT_CONTENT_TYPES = new Set(["application/octet-stream", "binary/octet-stream"]);

// Only metadata checks and cleanup use this deadline. Large files can take longer to copy.
const STORAGE_CONTROL_TIMEOUT_MS = 10_000;
const STORAGE_COPY_TIMEOUT_MS = 3 * 60 * 1000;

export type PendingUpload = { contentLength: number; contentType: string | null };

/**
 * Size and media type of an object the browser PUT under `pending/`, as
 * storage reports them. Fails when the browser never sent it or it is above
 * the size limit (the object is then discarded).
 */
export async function headPendingUpload(
  upload: UploadedFichier,
  signal = AbortSignal.timeout(STORAGE_CONTROL_TIMEOUT_MS),
): Promise<PendingUpload> {
  const { id, name } = upload;
  if (!isUploadId(id)) {
    throw new UploadedFichierError(400, `Identifiant de fichier invalide : ${id}`);
  }
  const head = await headObject(pendingKey(id), signal);
  if (!head) {
    throw new UploadedFichierError(
      400,
      `Le fichier ${name} n'a pas été reçu par le stockage. Veuillez le renvoyer.`,
    );
  }
  if (head.contentLength > getMaxUploadSizeBytes()) {
    await deleteObject(pendingKey(id), signal).catch(() => {});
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
  upload: UploadedFichier,
  maxBytes = Infinity,
): Promise<Buffer> {
  // Only the server-side validation read is timed. The browser has already uploaded the file.
  const signal = AbortSignal.timeout(3 * 60 * 1000);
  const pending = await headPendingUpload(upload, signal);
  const limit = Math.min(maxBytes, getMaxUploadSizeBytes());
  function checkSize(size: number) {
    if (size > limit) {
      throw new UploadedFichierError(413, `Le fichier ${upload.name} est trop volumineux.`);
    }
  }
  checkSize(pending.contentLength);
  const { body, contentLength } = await getObject(pendingKey(upload.id), signal).catch(
    onMissingUpload(upload.name),
  );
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
  upload: UploadedFichier;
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
  await discardPendingUpload(upload.id);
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
  upload: UploadedFichier,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
  options: { mediaType?: string } = {},
): Promise<Partial<File>> {
  const { id: uploadId, name } = upload;
  const pending = await headPendingUpload(upload);
  // Never let a client-selected upload ID overwrite the bytes of an existing file.
  const id = randomUUID() as File["id"];
  const key = fileKey(id);

  let file: Partial<File>;
  try {
    // The browser upload has finished. Give each in-bucket copy its own deadline.
    await copyObject(pendingKey(uploadId), key, AbortSignal.timeout(STORAGE_COPY_TIMEOUT_MS)).catch(
      onMissingUpload(name),
    );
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
    await deleteObject(key, AbortSignal.timeout(STORAGE_CONTROL_TIMEOUT_MS)).catch(() => {
      console.error("Échec du nettoyage de la copie d’un fichier.");
    });
    throw err;
  }

  await discardPendingUpload(uploadId);
  return file;
}

async function discardPendingUpload(uploadId: UploadedFichier["id"]) {
  const signal = AbortSignal.timeout(STORAGE_CONTROL_TIMEOUT_MS);
  await deleteObject(pendingKey(uploadId), signal).catch(() => {
    console.error("Échec de la suppression du fichier en attente.");
  });
}
