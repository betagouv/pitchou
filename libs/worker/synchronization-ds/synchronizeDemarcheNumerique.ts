import { initialFilesByTransaction, initialFileTracker } from "./initialFiles.ts";
import { deleteDossierByDSNumber, dumpDossiers } from "@pitchou/server/database/dossier.ts";
import { newDecisions } from "@pitchou/server/database/dossier/sync.ts";
import { deleteFichiersWithoutOtherReferences } from "@pitchou/server/database/fichier.ts";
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
  try {
    await withDeferredActionNotifications(options.transaction, () =>
      persistSynchronization(options),
    );
  } finally {
    initialFilesByTransaction.delete(options.transaction);
  }
}

async function persistSynchronization(options: SynchronizationOptions): Promise<void> {
  const { demarcheNumber, pitchouKeyToChampDS, transaction } = options;
  const prepared = await prepareSynchronization(options);
  const { dossiersDS, deletedNumbers, existingDossiers, dossiersForSync } = prepared;
  const { fileDossiers, retryIds, retryDecisions } = prepared;
  if (options.initialFiles) {
    initialFilesByTransaction.set(
      transaction,
      initialFileTracker(
        options.initialFiles,
        fileDossiers.map((d) => d.number),
        new Set(existingDossiers.map((d) => Number(d.demarche_numerique_number))),
        deletedNumbers,
      ),
    );
  }
  const fileDownloads = await startDossierFileDownloads(
    fileDossiers,
    demarcheNumber,
    pitchouKeyToChampDS,
    transaction,
  );

  // Finish DN and object-storage reads before taking the access lock for database writes.
  const files = await prepareDossierFiles(fileDownloads, transaction);
  const { dossiersToInitialize, dossiersToUpdate, dossiersChangedByEntreprises } =
    await persistSynchronizationPreparation(prepared, transaction);
  const replacedFiles = await repairDecisionFiles(
    [...dossiersToUpdate, { decision_administrative: retryDecisions }],
    transaction,
  );
  if (retryDecisions.length > 0) {
    const missing = await newDecisions(retryDecisions, transaction);
    if (missing.length > 0) await transaction("decision_administrative").insert(missing);
  }
  const dossiersChangedByColumns =
    dossiersToInitialize.length > 0 || dossiersToUpdate.length > 0
      ? await dumpDossiers(dossiersToInitialize, dossiersToUpdate, transaction)
      : undefined;

  const {
    dossierIdByDNNumber,
    dossiersChangedByEspeces,
    dossiersChangedByPiecesJointes,
    dossiersChangedByActeurs,
  } = await synchronizeRelationsAndFiles(dossiersDS, dossiersForSync, files, {
    fileDossiers,
    retryIds,
    demarcheNumber,
    pitchouKeyToChampDS,
    transaction,
  });

  // An active dossier may reuse a deleted dossier's file or an old decision in this batch.
  await deleteFichiersWithoutOtherReferences(replacedFiles, transaction);
  await deleteDossierByDSNumber([...deletedNumbers], transaction);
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
  updates: Pick<DossierForUpdate, "decision_administrative">[],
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
