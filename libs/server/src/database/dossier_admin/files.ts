import type { Knex } from "knex";
import { directDatabaseConnection } from "../../database.ts";
import { deleteFichiersWithoutOtherReferences } from "../fichier.ts";
import {
  registerUploadedFichier,
  registerValidatedUpload,
  type ValidatedUpload,
} from "../fichier_upload.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { default as File, FileId } from "@pitchou/types/database/public/File.ts";
import type { UploadedFichier } from "@pitchou/types/API_Pitchou.ts";
import { DossierNotCreatedInPitchouError, DossierNotFoundError } from "./errors.ts";
import { getDossierSyncStatus } from "./policy.ts";

/**
 * A file the browser sent to object storage. `media_type` overrides what
 * storage reports, for routes that derive it from the file name.
 */
export type AdminFileUpload = UploadedFichier & { media_type?: string };

function registerAdminUpload(file: AdminFileUpload, db: Knex.Transaction | Knex) {
  return registerUploadedFichier({ id: file.id, name: file.name }, db, {
    mediaType: file.media_type,
  });
}

async function requireNativeDossier(
  dossierId: DossierId,
  db: Knex.Transaction | Knex,
): Promise<void> {
  if (!(await getDossierSyncStatus(dossierId, db)).createdInPitchou) {
    throw new DossierNotCreatedInPitchouError(dossierId);
  }
}

export async function addPieceJointeFromAdmin(
  dossierId: DossierId,
  file: AdminFileUpload,
  db: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<Partial<File>> {
  return db.transaction(async (trx) => {
    await requireNativeDossier(dossierId, trx);
    const stored = await registerAdminUpload(file, trx);
    await trx("edge_dossier__fichier_pieces_jointes_petitionnaire").insert({
      dossier: dossierId,
      fichier: stored.id,
    });
    return stored;
  });
}

export async function deletePieceJointeFromAdmin(
  dossierId: DossierId,
  fichierId: FileId,
  db: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<number> {
  return db.transaction(async (trx) => {
    await requireNativeDossier(dossierId, trx);
    const deleted = await trx("edge_dossier__fichier_pieces_jointes_petitionnaire")
      .where({ dossier: dossierId, fichier: fichierId })
      .delete()
      .returning("fichier");
    await deleteFichiersWithoutOtherReferences(
      deleted.map((row) => row.fichier),
      trx,
    );
    return deleted.length;
  });
}

export async function replaceSpeciesFileInTransaction(
  dossierId: DossierId,
  fileId: FileId | null,
  trx: Knex.Transaction,
): Promise<FileId | undefined> {
  const current = await trx("dossier")
    .select("source", "especes_impactees")
    .where({ id: dossierId })
    .forUpdate()
    .first();
  if (!current) throw new DossierNotFoundError(dossierId);
  if (current.source !== "pitchou") throw new DossierNotCreatedInPitchouError(dossierId);
  const previous = current.especes_impactees;
  if (previous === fileId) return;
  await trx("dossier").update({ especes_impactees: fileId }).where({ id: dossierId });
  if (!previous) return;
  // Other dossiers may still rely on the same spreadsheet for their impact rows.
  await trx("impact_espece").where({ dossier: dossierId, source_file: previous }).delete();
  return previous;
}

export async function setEspecesImpacteesFromAdmin(
  dossierId: DossierId,
  file: ValidatedUpload,
  db: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<Partial<File>> {
  let storedFileId: FileId | undefined;
  try {
    return await db.transaction(async (trx) => {
      await requireNativeDossier(dossierId, trx);
      const stored = await registerValidatedUpload(file, trx);
      storedFileId = stored.id;
      const previous = await replaceSpeciesFileInTransaction(dossierId, stored.id, trx);
      if (previous) await deleteFichiersWithoutOtherReferences([previous], trx);
      return stored;
    });
  } catch (error) {
    if (storedFileId)
      await deleteFichiersWithoutOtherReferences([storedFileId], directDatabaseConnection).catch(
        () => {},
      );
    throw error;
  }
}

export async function deleteEspecesImpacteesFromAdmin(
  dossierId: DossierId,
  db: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<boolean> {
  return db.transaction(async (trx) => {
    const previous = await replaceSpeciesFileInTransaction(dossierId, null, trx);
    if (!previous) return false;
    await deleteFichiersWithoutOtherReferences([previous], trx);
    return true;
  });
}
