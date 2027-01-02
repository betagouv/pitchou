import { collectExpectedFiles } from "./edge_dossier__fichier_pieces_jointes_petitionnaire/candidates.ts";
import { findAttachmentChanges } from "./edge_dossier__fichier_pieces_jointes_petitionnaire/changes.ts";
import {
  deleteFileEdges,
  insertFileEdges,
  logRemovedFiles,
} from "./edge_dossier__fichier_pieces_jointes_petitionnaire/edges.ts";
import type { Knex } from "knex";

import { directDatabaseConnection } from "../database.ts";
import { deleteFichiersWithoutOtherReferences } from "./fichier.ts";

import type { FileId } from "@pitchou/types/database/public/File.ts";
import type { default as Dossier, DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { DossierDS88444 } from "@pitchou/types/demarche-numerique/apiSchema.ts";
import type { ChampDescriptor } from "@pitchou/types/demarche-numerique/schema.ts";
import type { DossierDemarcheNumerique88444 } from "@pitchou/types/demarche-numerique/Demarche88444.ts";

type FormField = keyof DossierDemarcheNumerique88444;

export async function synchronizeFichiersPiecesJointesPetitionnaireFromDS88444(
  fichiersPiecesJointesPetitionnaireByDossierId: Map<Dossier["id"], FileId[]>,
  dossiersDS: DossierDS88444[],
  dossierIdByDS_number: Map<DossierDS88444["number"], Dossier["id"]>,
  pitchouKeyToChampDS: Map<keyof DossierDemarcheNumerique88444, ChampDescriptor["id"]>,
  fieldsWithPiecesJointes: FormField[],
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
  recoveredInitial?: ReadonlyMap<number, ReadonlySet<FileId>>,
): Promise<Set<DossierId>> {
  if (!databaseConnection.isTransaction)
    return databaseConnection.transaction((trx) =>
      synchronizeFichiersPiecesJointesPetitionnaireFromDS88444(
        fichiersPiecesJointesPetitionnaireByDossierId,
        dossiersDS,
        dossierIdByDS_number,
        pitchouKeyToChampDS,
        fieldsWithPiecesJointes,
        trx,
        recoveredInitial,
      ),
    );
  const expectedFiles = collectExpectedFiles(
    dossiersDS,
    dossierIdByDS_number,
    pitchouKeyToChampDS,
    fieldsWithPiecesJointes,
  );
  const { removed, replaced, repairs } = await findAttachmentChanges(
    expectedFiles,
    fichiersPiecesJointesPetitionnaireByDossierId,
    databaseConnection,
  );
  // As with a repaired copy, a late initial download is not an applicant edit.
  for (const [number, ids] of recoveredInitial ?? []) {
    const dossier = dossierIdByDS_number.get(number);
    if (dossier) repairs.set(dossier, new Set([...(repairs.get(dossier) ?? []), ...ids]));
  }
  const edgesToDelete = [...removed, ...replaced];

  await deleteFileEdges(edgesToDelete, databaseConnection);

  const edgesFichierDossierPiecesJointePetitionnaires = [
    ...fichiersPiecesJointesPetitionnaireByDossierId,
  ]
    .map(([dossierId, fichierIds]) =>
      fichierIds.map((fichierId) => ({ fichier: fichierId, dossier: dossierId })),
    )
    .flat();

  const dossiersWithNewPiecesJointes = new Set<DossierId>(removed.map(({ dossier }) => dossier));
  await logRemovedFiles(removed, databaseConnection);

  await insertFileEdges(
    edgesFichierDossierPiecesJointePetitionnaires,
    dossiersWithNewPiecesJointes,
    databaseConnection,
    repairs,
  );

  // A removed file may be linked to another dossier in this same batch.
  // Finish all link mutations before deciding which files are orphaned.
  await deleteFichiersWithoutOtherReferences(
    [...new Set(edgesToDelete.map((edge) => edge.fichier))],
    databaseConnection,
  );
  return dossiersWithNewPiecesJointes;
}
