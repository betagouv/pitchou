import { deleteDossierByDSNumber, dumpDossiers } from "@pitchou/server/database/dossier.ts";
import { deleteFichiersWithoutOtherReferences } from "@pitchou/server/database/fichier.ts";
import getAllDeletedDossiers from "@pitchou/server/demarche-numerique/getAllDeletedDossiers.ts";
import { withDeferredActionNotifications } from "@pitchou/server/dossierNotificationEmails/actions.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";
import type { DossierForUpdate } from "@pitchou/types/demarche-numerique/DossierForSynchronization.ts";
import { updateNotification } from "./synchronization-notification.ts";
import {
  persistSynchronizationPreparation,
  prepareSynchronization,
  type SynchronizationOptions,
} from "./synchronizeDemarcheNumerique/preparation.ts";
import {
  markInitialDossierActions,
  synchronizeRelationsAndFiles,
} from "./synchronizeDemarcheNumerique/relations.ts";
import { prepareDossierFiles, startDossierFileDownloads } from "./synchronizeDossierFiles.ts";

export async function synchronizeDemarcheNumerique(options: SynchronizationOptions): Promise<void> {
  return withDeferredActionNotifications(options.transaction, () =>
    persistSynchronization(options),
  );
}

async function persistSynchronization(options: SynchronizationOptions): Promise<void> {
  const { apiToken, demarcheNumber, pitchouKeyToChampDS, transaction } = options;
  const deletedDossiersP = getAllDeletedDossiers(apiToken, demarcheNumber);
  const prepared = await prepareSynchronization(options);
  const { dossiersDS, existingDossiers, dossiersForSync } = prepared;
  const fileDownloads = await startDossierFileDownloads(
    dossiersDS,
    demarcheNumber,
    pitchouKeyToChampDS,
    transaction,
  );

  // Finish DN and object-storage reads before taking the access lock for database writes.
  const files = await prepareDossierFiles(fileDownloads, transaction);
  const deleted = await deletedDossiersP;
  const { dossiersToInitialize, dossiersToUpdate, dossiersChangedByEntreprises } =
    await persistSynchronizationPreparation(prepared, transaction);
  const replacedFiles = await repairDecisionFiles(dossiersToUpdate, transaction);
  const dossiersChangedByColumns =
    dossiersToInitialize.length > 0 || dossiersToUpdate.length > 0
      ? await dumpDossiers(dossiersToInitialize, dossiersToUpdate, transaction)
      : undefined;
  await deleteDossierByDSNumber(
    deleted.map(({ number }) => number),
    transaction,
  );

  const {
    dossierIdByDNNumber,
    dossiersChangedByEspeces,
    dossiersChangedByPiecesJointes,
    dossiersChangedByActeurs,
  } = await synchronizeRelationsAndFiles(dossiersDS, dossiersForSync, files, {
    demarcheNumber,
    pitchouKeyToChampDS,
    transaction,
  });

  // An old decision file may have gained another reference in this batch.
  await deleteFichiersWithoutOtherReferences(replacedFiles, transaction);
  await markInitialDossierActions(existingDossiers, dossierIdByDNNumber, transaction);

  // Only the dossiers this synchronization found actually modified are marked
  // unread; what changed in each of them is in its historique.
  await updateNotification(
    dossiersDS,
    dossierIdByDNNumber,
    new Set<DossierId>([
      ...dossiersChangedByEntreprises,
      ...(dossiersChangedByColumns ?? []),
      ...(dossiersChangedByEspeces ?? []),
      ...(dossiersChangedByPiecesJointes ?? []),
      ...(dossiersChangedByActeurs ?? []),
    ]),
    transaction,
  );
}

// dumpDossiers identifies decisions by dossier and file ID. Switch the link under
// the access lock first so a corrected download preserves the instructor's edits.
async function repairDecisionFiles(
  updates: DossierForUpdate[],
  transaction: SynchronizationOptions["transaction"],
) {
  const pairs = updates.flatMap(({ decision_administrative }) =>
    (decision_administrative ?? []).flatMap(({ dossier, fichier }) =>
      dossier && fichier ? [{ dossier, fichier }] : [],
    ),
  );
  if (pairs.length === 0) return [];

  const { rows }: { rows: { id: FileId }[] } = await transaction.raw(
    `UPDATE decision_administrative AS decision
     SET fichier = replacement.id
     FROM unnest(?::integer[], ?::uuid[]) AS incoming(dossier, fichier)
     JOIN file AS replacement ON replacement.id = incoming.fichier
     JOIN file AS previous ON previous.demarche_numerique_checksum = replacement.demarche_numerique_checksum
       AND previous.name = replacement.name
       AND previous.media_type = replacement.media_type
       AND previous.size <> replacement.size
     WHERE decision.dossier = incoming.dossier AND decision.fichier = previous.id
       AND previous.demarche_numerique_checksum <> ''
     RETURNING previous.id`,
    [pairs.map(({ dossier }) => dossier), pairs.map(({ fichier }) => fichier)],
  );
  return [...new Set(rows.map(({ id }) => id))];
}
