import { sendFilesToStorage } from "@pitchou/common/storageUpload.ts";
import { store } from "#lib/state/store.svelte.ts";
import { uploadProgress } from "./uploadProgress.svelte.ts";
import type { UploadedFichier } from "@pitchou/types/API_Pitchou.ts";
import type Dossier from "@pitchou/types/database/public/Dossier.ts";

/**
 * Sends `files` straight to object storage through signed URLs, so the bytes
 * never go through the app server. Returns the references the API expects in
 * place of the file contents.
 */
export async function uploadFichiers(
  dossierId: Dossier["id"],
  files: File[],
): Promise<UploadedFichier[]> {
  if (files.length === 0) return [];
  const createUploadUrls = store.capabilities.createUploadUrls;
  if (!createUploadUrls) {
    throw new Error(`Pas les droits suffisants pour envoyer des fichiers`);
  }

  try {
    return await sendFilesToStorage(
      files,
      (size) => createUploadUrls({ dossier: dossierId, files: [{ size }] }),
      (fraction) => {
        uploadProgress.fraction = fraction;
      },
    );
  } finally {
    uploadProgress.fraction = null;
  }
}
