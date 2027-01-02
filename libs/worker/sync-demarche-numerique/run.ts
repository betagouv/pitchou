import { dispatchArrivalEmailsAfterCommit } from "@pitchou/server/dossierNotificationEmails.ts";
import {
  addDemarcheNumerique88444SynchronizationResult,
  closeDatabaseConnection,
  directDatabaseConnection,
} from "@pitchou/server/database.ts";
import { trackFichierDeletions } from "@pitchou/server/database/fichier.ts";
import { DemarcheNumeriqueRequestError } from "@pitchou/server/demarche-numerique/queryGraphQL.ts";
import { format } from "date-fns/format";
import { formatDistanceToNow } from "date-fns/formatDistanceToNow";
import { fr } from "date-fns/locale/fr";
import type { Knex } from "knex";
import { loadConfiguration } from "./configuration.ts";
import { runImportTransaction } from "../synchronization-ds/importTransaction.ts";
import { synchronizeDemarcheNumerique } from "../synchronization-ds/synchronizeDemarcheNumerique.ts";
import {
  acquireSyncLock,
  initializeCheckpoint,
  readCheckpoint,
  saveCheckpoint,
} from "./checkpoint.ts";

const synchronizationStages = {
  configuration: "Configuration de la synchronisation",
  openTransaction: "Ouverture de la transaction",
  synchronize: "Synchronisation des dossiers",
  commit: "Validation de la transaction",
  saveStatus: "Enregistrement du résultat",
  notifications: "Envoi des notifications",
  closeConnection: "Fermeture de la connexion à la base de données",
} as const;

function synchronizationFailure(stage: keyof typeof synchronizationStages): string {
  return `Échec de la synchronisation · ${synchronizationStages[stage]}`;
}

async function recordCommittedImport(incomplete: boolean) {
  const error = incomplete
    ? "Synchronisation incomplète · certains fichiers n’ont pas pu être importés."
    : null;
  await addDemarcheNumerique88444SynchronizationResult({
    success: !incomplete,
    timestamp: new Date(),
    error,
  });
  if (error) console.error(error);
  else console.log("Synchronisation terminée, transaction validée");
}

async function importWindow(
  options: NonNullable<Awaited<ReturnType<typeof loadConfiguration>>>,
  transaction: Knex.Transaction,
  failed: ReadonlySet<number>,
) {
  const { demarcheNumber } = options;
  const backfill = options.lastModified !== undefined;
  const startedAt = new Date();
  const state = await readCheckpoint(transaction, demarcheNumber, startedAt);
  const { pending } = state;
  const lastModified = options.lastModified ?? state.scheduledStart;
  console.info(
    "Synchronisation des dossiers de la démarche",
    demarcheNumber,
    "modifiés depuis le",
    format(lastModified, "d MMMM yyyy (HH:mm O)", { locale: fr }),
    `(${formatDistanceToNow(lastModified, { locale: fr })})`,
  );
  await synchronizeDemarcheNumerique({
    ...options,
    lastModified,
    transaction,
    pending,
    initialFiles: state.initialFiles,
    retryPending: !backfill,
  });
  for (const number of failed) pending.add(number);
  const checkpoint = backfill ? undefined : startedAt;
  await saveCheckpoint(transaction, demarcheNumber, state, checkpoint);
  return pending.size > 0;
}

export async function runSynchronization(commandArgs: string[]): Promise<number> {
  let stage: Parameters<typeof synchronizationFailure>[0] = "configuration";
  let committed = false;
  let waitForCleanup: (() => Promise<void>) | undefined;
  let exitCode = 0;
  try {
    const options = await loadConfiguration(commandArgs);
    if (!options) return 1;
    stage = "openTransaction";
    const { demarcheNumber } = options;
    const backfill = options.lastModified !== undefined;
    await initializeCheckpoint(directDatabaseConnection, demarcheNumber);
    const outcome = await runImportTransaction(
      directDatabaseConnection,
      async (transaction, failed) => {
        stage = "synchronize";
        if (!(await acquireSyncLock(transaction, demarcheNumber, backfill))) return;
        waitForCleanup = trackFichierDeletions(transaction);
        const hasPending = await importWindow(options, transaction, failed);
        stage = "commit";
        return { hasPending };
      },
    );
    committed = true;
    if (outcome.result) {
      stage = "saveStatus";
      const incomplete = backfill ? outcome.incomplete : outcome.result.hasPending;
      if (incomplete || !outcome.result.hasPending) await recordCommittedImport(incomplete);
      else console.info("Période synchronisée. Des dossiers restent à synchroniser.");
      if (incomplete) exitCode = 1;
      stage = "notifications";
      await dispatchArrivalEmailsAfterCommit();
    } else {
      console.info("Synchronisation ignorée, une autre synchronisation est déjà en cours.");
    }
  } catch (error) {
    exitCode = 1;
    const message =
      error instanceof DemarcheNumeriqueRequestError
        ? error.message
        : synchronizationFailure(stage);
    console.error(message);
    // Record a database failure only after configuration and before a successful commit.
    if (!committed && stage !== "configuration") {
      try {
        await addDemarcheNumerique88444SynchronizationResult({
          success: false,
          timestamp: new Date(),
          error: message,
        });
      } catch {
        console.error(synchronizationFailure("saveStatus"));
      }
    }
  } finally {
    await waitForCleanup?.();
    console.log("Fin de la synchronisation, fermeture de la connexion à la base de données");
    try {
      await closeDatabaseConnection();
    } catch {
      exitCode = 1;
      console.error(synchronizationFailure("closeConnection"));
    }
  }
  return exitCode;
}
