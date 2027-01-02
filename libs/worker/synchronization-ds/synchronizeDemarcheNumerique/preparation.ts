import type { InitialFiles } from "../initialFiles.ts";
import {
  getActiviteReferentiel,
  registerActiviteLabels,
} from "@pitchou/server/database/activite.ts";
import { getDossierIdsFromDS_Ids } from "@pitchou/server/database/dossier.ts";
import getAllDeletedDossiers from "@pitchou/server/demarche-numerique/getAllDeletedDossiers.ts";
import { getRecentlyUpdatedDossiers } from "@pitchou/server/demarche-numerique/getRecentlyUpdatedDossiers.ts";
import type { DossierDemarcheNumerique88444 } from "@pitchou/types/demarche-numerique/Demarche88444.ts";
import type { DossierDS88444 } from "@pitchou/types/demarche-numerique/apiSchema.ts";
import type { ChampDescriptor } from "@pitchou/types/demarche-numerique/schema.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { Knex } from "knex";
import { makeDecisionAdministrativeFromTraitementDS } from "../makeDossiersForSynchronization/persistenceMapping.ts";
import { retryDossiers } from "./retry.ts";
import { downloadNewFichiersMotivation } from "../downloadNewFichiersByType.ts";
import {
  getPersonnesEntreprisesData88444,
  makeDossiersForSynchronization,
  type GetPersonnesEntreprisesData,
  type MakeCommonDossierColumnsForSync,
} from "../makeDossiersForSynchronization.ts";
import { makeCommonDossierColumnsForSync88444 } from "../makeCommonDossierColumnsForSync88444.ts";
import { prepareDossiersForPersistence } from "../prepareDossiersForPersistence.ts";

export type SynchronizationOptions = {
  apiToken: string;
  demarcheNumber: number;
  lastModified: Date;
  pending?: Set<number>;
  initialFiles?: InitialFiles;
  retryPending?: boolean;
  pitchouKeyToChampDS: Map<keyof DossierDemarcheNumerique88444, ChampDescriptor["id"]>;
  pitchouKeyToAnnotationDS: Map<string, ChampDescriptor["id"]>;
  transaction: Knex.Transaction;
};

function selectDossiers(recent: DossierDS88444[], deletedNumbers: ReadonlySet<number>) {
  const selected = new Map<number, DossierDS88444>();
  for (const dossier of recent) {
    if (deletedNumbers.has(dossier.number)) continue;
    const previous = selected.get(dossier.number);
    if (previous) {
      if (previous.id !== dossier.id) {
        throw new Error("Identifiants incompatibles pour un même numéro de dossier DN.");
      }
      // Pages may overlap. Keep the first occurrence on a tie, and prefer a dated copy.
      const currentTime = new Date(dossier.dateDerniereModification).getTime();
      const previousTime = new Date(previous.dateDerniereModification).getTime();
      if (!Number.isFinite(currentTime) || currentTime <= previousTime) continue;
    }
    selected.set(dossier.number, dossier);
  }
  return [...selected.values()];
}

export async function prepareSynchronization(options: SynchronizationOptions) {
  const {
    apiToken,
    demarcheNumber,
    lastModified,
    pitchouKeyToChampDS,
    pitchouKeyToAnnotationDS,
    transaction,
    pending,
  } = options;
  const [recent, deleted]: [DossierDS88444[], { number: number }[]] = await Promise.all([
    getRecentlyUpdatedDossiers(apiToken, demarcheNumber, lastModified),
    getAllDeletedDossiers(apiToken, demarcheNumber),
  ]);
  // DN can report the same dossier in both lists. Deletion takes priority over import.
  const deletedNumbers = new Set(deleted.map(({ number }) => number));
  const dossiersDS = selectDossiers(recent, deletedNumbers);
  let retries: DossierDS88444[] = [];
  if (pending && pending.size > 0) {
    // Current versions are already being imported. Failed files will requeue their dossier.
    for (const number of deletedNumbers) pending.delete(number);
    for (const dossier of dossiersDS) pending.delete(dossier.number);
    if (options.retryPending && pending.size > 0) retries = await retryDossiers(options, pending);
  }
  // Never replay old company, contact, message or routing data during a file retry.
  const fileDossiers = [...dossiersDS, ...retries];
  console.info("Nombre de dossiers", fileDossiers.length);

  const existingDossiers = await getDossierIdsFromDS_Ids(
    fileDossiers.map(({ id }) => id),
    transaction,
  );
  const dossierNumberToDossierId = new Map(
    existingDossiers.map(({ demarche_numerique_number, id }) => [demarche_numerique_number, id]),
  );
  const motivations = await downloadNewFichiersMotivation(fileDossiers, transaction);
  const retryIds = new Map<number, DossierId>();
  const retryDecisions = retries.flatMap((d) => {
    const id = dossierNumberToDossierId.get(String(d.number));
    if (!id) throw new Error("Dossier à reprendre introuvable.");
    retryIds.set(d.number, id);
    return makeDecisionAdministrativeFromTraitementDS(d, motivations, id);
  });
  if (demarcheNumber !== 88444) {
    throw new Error(
      `Les fonctions nécessaires pour asssocier les questions du formulaire de la démarche aux données Pitchou n'ont pas été trouvées pour la Démarche numéro ${demarcheNumber}.`,
    );
  }
  const { dossiersToInitializeForSync, dossiersToUpdateForSync } =
    await mapDossiersForSynchronization(
      dossiersDS,
      demarcheNumber,
      dossierNumberToDossierId,
      motivations,
      pitchouKeyToChampDS,
      pitchouKeyToAnnotationDS,
      transaction,
    );
  const dossiersForSync = [...dossiersToInitializeForSync, ...dossiersToUpdateForSync];
  return {
    fileDossiers,
    retryIds,
    retryDecisions,
    dossiersDS,
    deletedNumbers,
    existingDossiers,
    dossiersForSync,
    dossiersToInitializeForSync,
    dossiersToUpdateForSync,
  };
}

export async function persistSynchronizationPreparation(
  {
    dossiersForSync,
    dossiersToInitializeForSync,
    dossiersToUpdateForSync,
  }: Awaited<ReturnType<typeof prepareSynchronization>>,
  transaction: Knex.Transaction,
) {
  // Company history and activity labels must follow the same lock order as admin writes.
  await transaction.raw("select pg_advisory_xact_lock(2105102026)");
  const activiteLabels = new Set(
    dossiersForSync
      .map(({ dossier }) => dossier.main_activite)
      .filter((label): label is string => !!label),
  );
  await registerActiviteLabels([...activiteLabels], transaction);
  return prepareDossiersForPersistence(
    dossiersToInitializeForSync,
    dossiersToUpdateForSync,
    transaction,
  );
}

async function mapDossiersForSynchronization(
  dossiersDS: DossierDS88444[],
  demarcheNumber: number,
  dossierNumberToDossierId: Map<string, DossierId>,
  motivations: Awaited<ReturnType<typeof downloadNewFichiersMotivation>>,
  pitchouKeyToChampDS: SynchronizationOptions["pitchouKeyToChampDS"],
  pitchouKeyToAnnotationDS: SynchronizationOptions["pitchouKeyToAnnotationDS"],
  transaction: Knex.Transaction,
) {
  // Business rules in the column mapping compare activity codes; labels first seen in this
  // batch are not in the map yet and resolve to "autre" until an admin groups them.
  const { labels: activiteLabelRows } = await getActiviteReferentiel(transaction);
  const activiteCodeByLabel = new Map(
    activiteLabelRows.map(({ label, activite_code }) => [label, activite_code]),
  );
  const makeDossierColumns = (
    dossierDS: DossierDS88444,
    keyToChampDS: Map<keyof DossierDemarcheNumerique88444, ChampDescriptor["id"]>,
  ) => makeCommonDossierColumnsForSync88444(dossierDS, keyToChampDS, activiteCodeByLabel);
  const { dossiersToInitializeForSync, dossiersToUpdateForSync } =
    await makeDossiersForSynchronization(
      dossiersDS,
      demarcheNumber,
      dossierNumberToDossierId,
      motivations,
      pitchouKeyToChampDS,
      pitchouKeyToAnnotationDS,
      getPersonnesEntreprisesData88444 as unknown as GetPersonnesEntreprisesData,
      makeDossierColumns as unknown as MakeCommonDossierColumnsForSync,
    );
  return { dossiersToInitializeForSync, dossiersToUpdateForSync };
}
