import { withAdminWriteAccess } from "#lib/server/writeAccess.ts";
import { json } from "@sveltejs/kit";

import type { RequestHandler } from "./$types";
import { addPieceJointeFromAdmin } from "@pitchou/server/database/dossier_admin_files.ts";
import { withUploadTransaction } from "@pitchou/server/database/fichier_upload.ts";
import { UploadedFichierError } from "@pitchou/server/upload.ts";
import { parseDossierId, throwHttpErrorForAdminDossier } from "#lib/server/dossierValidation.ts";
import { readSingleUpload, throwUploadedFichierHttpError } from "#lib/server/uploadedFichier.ts";

// Auth is enforced upstream by hooks.server.ts (session and permissions).
/** Attaches a file the browser already sent to object storage (`{ file: { id, name } }`). */
export const POST: RequestHandler = async ({ params, request, locals }) => {
  const dossierId = parseDossierId(params.dossierId!);
  const upload = await readSingleUpload(request, locals.user!.id);

  try {
    const stored = await withUploadTransaction(
      (trx) => addPieceJointeFromAdmin(dossierId, upload, trx),
      (write) => withAdminWriteAccess(locals, "admin:dossiers:files", write),
    );
    return json(stored, { status: 201 });
  } catch (err) {
    if (err instanceof UploadedFichierError) throwUploadedFichierHttpError(err);
    throwHttpErrorForAdminDossier(err);
  }
};
