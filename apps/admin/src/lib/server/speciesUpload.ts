import { error } from "@sveltejs/kit";
import { assertSpeciesSpreadsheet } from "@pitchou/common/especesUtils.ts";
import {
  loadPendingUploadContent,
  type ValidatedUpload,
} from "@pitchou/server/database/fichier_upload.ts";
import type { UploadedFichier } from "@pitchou/types/API_Pitchou.ts";
import {
  maxSpeciesFileBytes,
  speciesFileFormat,
  speciesFileMediaType,
  unsupportedSpeciesFormat,
} from "#lib/speciesFile.ts";
import { throwUploadedFichierHttpError } from "./uploadedFichier.ts";

/**
 * Checks a species spreadsheet the browser sent to storage (its name, then the
 * sheet itself) and returns it ready to register with the right media type.
 */
export async function validateSpeciesUpload(upload: UploadedFichier): Promise<ValidatedUpload> {
  const format = speciesFileFormat(upload.name);
  if (!format) error(400, unsupportedSpeciesFormat);

  let content: Buffer;
  try {
    content = await loadPendingUploadContent(upload, maxSpeciesFileBytes);
  } catch (err) {
    if (err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError")) {
      error(504, "La lecture du tableur a pris trop de temps. Veuillez réessayer.");
    }
    throwUploadedFichierHttpError(err);
  }
  const snapshot = Uint8Array.from(content).buffer;
  try {
    await assertSpeciesSpreadsheet(snapshot, format);
  } catch (caught) {
    error(400, caught instanceof Error ? caught.message : "Le tableur n'est pas valide.");
  }
  return { upload, bytes: Buffer.from(snapshot), mediaType: speciesFileMediaType(format) };
}
