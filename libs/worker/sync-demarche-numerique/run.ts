import { dispatchArrivalEmailsAfterCommit } from "@pitchou/server/dossierNotificationEmails.ts";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { isValidDate } from "@pitchou/common/typeFormat.ts";
import {
  addDemarcheNumerique88444SynchronizationResult,
  closeDatabaseConnection,
  directDatabaseConnection,
} from "@pitchou/server/database.ts";
import { trackFichierDeletions } from "@pitchou/server/database/fichier.ts";
import { DemarcheNumeriqueRequestError } from "@pitchou/server/demarche-numerique/queryGraphQL.ts";
import type { DossierDemarcheNumerique88444 } from "@pitchou/types/demarche-numerique/Demarche88444.ts";
import type { AnnotationsPriveesDemarcheNumerique88444 } from "@pitchou/types/demarche-numerique/Demarche88444.ts";
import type { SchemaDemarcheSimplifiee } from "@pitchou/types/demarche-numerique/schema.ts";
import type { ChampDescriptor } from "@pitchou/types/demarche-numerique/schema.ts";
import { format } from "date-fns/format";
import { formatDistanceToNow } from "date-fns/formatDistanceToNow";
import { fr } from "date-fns/locale/fr";
import { parseArgs } from "node:util";
import type { Knex } from "knex";
import { runImportTransaction } from "../synchronization-ds/importTransaction.ts";
import { synchronizeDemarcheNumerique } from "../synchronization-ds/synchronizeDemarcheNumerique.ts";
import { advanceCheckpoint, initializeCheckpoint, scheduledWindowStart } from "./checkpoint.ts";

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

async function loadConfiguration(commandArgs: string[]) {
  const apiToken = process.env.DEMARCHE_SIMPLIFIEE_API_TOKEN;
  if (!apiToken) {
    console.error("La variable DEMARCHE_SIMPLIFIEE_API_TOKEN est requise.");
    return;
  }
  if (!process.env.DATABASE_URL) {
    console.error("La variable DATABASE_URL est requise.");
    return;
  }
  const { values: args } = parseArgs({
    args: commandArgs,
    options: { IdSchemaDS: { type: "string" }, lastModified: { type: "string" } },
  });
  if (!args.IdSchemaDS) {
    const files = await readdir(
      join(import.meta.dirname, "../../../data/demarche-numerique/schema-DS"),
    );
    console.error(`
Aucun argument --IdSchemaDS n'a été fourni.
Voici la liste des ids des schémas DS disponibles :
  - ${files.map((file) => file.slice(0, -".json".length)).join("\n  - ")}
`);
    return;
  }

  const lastModified =
    typeof args.lastModified === "string" && isValidDate(new Date(args.lastModified))
      ? new Date(args.lastModified)
      : undefined;
  const schema: SchemaDemarcheSimplifiee = (
    await import(`../../../data/demarche-numerique/schema-DS/${args.IdSchemaDS}.json`, {
      with: { type: "json" },
    })
  ).default;

  const pitchouKeyToChampDS = new Map(
    schema.revision.champDescriptors.map(({ label, id }) => [label, id] as const),
  ) as Map<keyof DossierDemarcheNumerique88444, ChampDescriptor["id"]>;
  const pitchouKeyToAnnotationDS = new Map(
    schema.revision.annotationDescriptors.map(({ label, id }) => [label, id] as const),
  ) as Map<keyof AnnotationsPriveesDemarcheNumerique88444, ChampDescriptor["id"]>;

  return {
    apiToken,
    demarcheNumber: schema.number,
    lastModified,
    pitchouKeyToChampDS,
    pitchouKeyToAnnotationDS,
  };
}

// Use a separate lock so DN reads and downloads never block instructor edits.
async function acquireSyncLock(trx: Knex.Transaction, demarcheNumber: number, backfill: boolean) {
  const { rows } = await trx.raw(
    "select pg_try_advisory_xact_lock(hashtext('pitchou.dn.sync'), ?) as locked",
    [demarcheNumber],
  );
  if (rows[0].locked) return true;
  if (!backfill) return false;

  console.info("En attente de la fin de la synchronisation en cours.");
  await trx.raw("select pg_advisory_xact_lock(hashtext('pitchou.dn.sync'), ?)", [demarcheNumber]);
  return true;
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
    if (!backfill) await initializeCheckpoint(directDatabaseConnection, demarcheNumber);
    const outcome = await runImportTransaction(directDatabaseConnection, async (transaction) => {
      stage = "synchronize";
      if (!(await acquireSyncLock(transaction, demarcheNumber, backfill))) return false;
      waitForCleanup = trackFichierDeletions(transaction);
      const startedAt = new Date();
      const lastModified =
        options.lastModified ??
        (await scheduledWindowStart(transaction, demarcheNumber, startedAt));
      console.info(
        "Synchronisation des dossiers de la démarche",
        demarcheNumber,
        "modifiés depuis le",
        format(lastModified, "d MMMM yyyy (HH:mm O)", { locale: fr }),
        `(${formatDistanceToNow(lastModified, { locale: fr })})`,
      );
      await synchronizeDemarcheNumerique({ ...options, lastModified, transaction });
      if (!backfill) await advanceCheckpoint(transaction, demarcheNumber, startedAt);
      stage = "commit";
      return true;
    });
    committed = true;
    const { result: ran, incomplete } = outcome;
    if (ran) {
      stage = "saveStatus";
      await recordCommittedImport(incomplete);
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
