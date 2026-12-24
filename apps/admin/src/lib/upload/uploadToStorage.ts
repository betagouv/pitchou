import { sendFilesToStorage } from "@pitchou/common/storageUpload.ts";
import { checkResponse } from "#lib/actions/adminResponse.ts";
import { uploadProgress } from "./uploadProgress.svelte.ts";
import type { UploadUrl, UploadedFichier } from "@pitchou/types/API_Pitchou.ts";

async function createUploadUrls(size: number): Promise<UploadUrl[]> {
  const response = await fetch("/api/fichiers/upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ files: [{ size }] }),
  });
  await checkResponse(response, "de la préparation de l'envoi des fichiers");
  return (await response.json()) as UploadUrl[];
}

/**
 * Sends `files` straight to object storage through signed URLs, so the bytes
 * never go through the app server. Returns the references the API expects in
 * place of the file contents, in the same order.
 */
export async function uploadFichiers(files: File[]): Promise<UploadedFichier[]> {
  if (files.length === 0) return [];
  try {
    return await sendFilesToStorage(files, createUploadUrls, (fraction) => {
      uploadProgress.fraction = fraction;
    });
  } finally {
    uploadProgress.fraction = null;
  }
}
