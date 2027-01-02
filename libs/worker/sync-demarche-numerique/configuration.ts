import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { isValidDate } from "@pitchou/common/typeFormat.ts";
import type {
  DossierDemarcheNumerique88444,
  AnnotationsPriveesDemarcheNumerique88444,
} from "@pitchou/types/demarche-numerique/Demarche88444.ts";
import type { SchemaDemarcheSimplifiee } from "@pitchou/types/demarche-numerique/schema.ts";
import type { ChampDescriptor } from "@pitchou/types/demarche-numerique/schema.ts";
import { parseArgs } from "node:util";

export async function loadConfiguration(commandArgs: string[]) {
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

  const lastModified = args.lastModified === undefined ? undefined : new Date(args.lastModified);
  if (lastModified && !isValidDate(lastModified)) {
    console.error("La date de début de synchronisation est invalide.");
    return;
  }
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
