import { dispatchArrivalEmailsAfterCommit } from "@pitchou/server/dossierNotificationEmails.ts";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { isValidDate } from "@pitchou/common/typeFormat.ts";
import {
  addDemarcheNumerique88444SynchronizationResult,
  closeDatabaseConnection,
  directDatabaseConnection,
} from "@pitchou/server/database.ts";
import { DemarcheNumeriqueRequestError } from "@pitchou/server/demarche-numerique/queryGraphQL.ts";
import type { DossierDemarcheNumerique88444 } from "@pitchou/types/demarche-numerique/Demarche88444.ts";
import type { AnnotationsPriveesDemarcheNumerique88444 } from "@pitchou/types/demarche-numerique/Demarche88444.ts";
import type { SchemaDemarcheSimplifiee } from "@pitchou/types/demarche-numerique/schema.ts";
import type { ChampDescriptor } from "@pitchou/types/demarche-numerique/schema.ts";
import { format } from "date-fns/format";
import { formatDistanceToNow } from "date-fns/formatDistanceToNow";
import { sub } from "date-fns/sub";
import { fr } from "date-fns/locale/fr";
import { parseArgs } from "node:util";
import { synchronizeDemarcheNumerique } from "../synchronization-ds/synchronizeDemarcheNumerique.ts";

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
      : sub(new Date(), { hours: 12 });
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

export async function runSynchronization(commandArgs: string[]): Promise<number> {
  let stage: Parameters<typeof synchronizationFailure>[0] = "configuration";
  let committed = false;
  let exitCode = 0;
  try {
    const options = await loadConfiguration(commandArgs);
    if (!options) return 1;
    console.info(
      "Synchronisation des dossiers de la démarche",
      options.demarcheNumber,
      "modifiés depuis le",
      format(options.lastModified, "d MMMM yyyy (HH:mm O)", { locale: fr }),
      `(${formatDistanceToNow(options.lastModified, { locale: fr })})`,
    );

    stage = "openTransaction";
    await directDatabaseConnection.transaction(async (transaction) => {
      stage = "synchronize";
      await synchronizeDemarcheNumerique({ ...options, transaction });
      stage = "commit";
    });
    committed = true;
    stage = "saveStatus";
    await addDemarcheNumerique88444SynchronizationResult({
      success: true,
      timestamp: new Date(),
      error: null,
    });
    console.log("Synchronisation terminée, transaction validée");
    stage = "notifications";
    await dispatchArrivalEmailsAfterCommit();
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
