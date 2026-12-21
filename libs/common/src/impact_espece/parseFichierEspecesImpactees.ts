import { parseSpeciesSheets } from "../especes/importSpreadsheet.ts";
import { isODSFile, readSpeciesSheets } from "../especes/spreadsheetContent.ts";

import type { EspeceProtegee } from "@pitchou/types/especes.d.ts";
import type {
  AnomalieFichierEspeces,
  DescriptionMenacesEspeces,
} from "@pitchou/types/especesImpact.d.ts";
import type { ActivitesMethodesMoyensDePoursuiteBundle } from "@pitchou/types/pitchouState.ts";

export type ResultatImportFichierEspeces = {
  impactEspece: DescriptionMenacesEspeces;
  anomalies: AnomalieFichierEspeces[];
};

export const EMPTY_IMPACT_ESPECE: DescriptionMenacesEspeces = {
  oiseau: [],
  "faune non-oiseau": [],
  flore: [],
};

export async function parseFichierEspecesImpactees(
  fichier: ArrayBuffer,
  especeByCD_REF: Map<EspeceProtegee["CD_REF"], EspeceProtegee>,
  referentiel: ActivitesMethodesMoyensDePoursuiteBundle,
): Promise<ResultatImportFichierEspeces> {
  const anomalies: AnomalieFichierEspeces[] = [];

  const maps = {
    activites: referentiel.activités,
    methodes: referentiel.méthodes,
    moyens: referentiel.moyensDePoursuite,
  };

  try {
    const sheets = await readSpeciesSheets(fichier);
    const description = await parseSpeciesSheets(sheets, especeByCD_REF, maps, (anomalie) =>
      anomalies.push(anomalie),
    );
    if (anomalies.some(({ ligne }) => ligne !== undefined) && isODSFile(fichier)) {
      try {
        const { correctOdsRowNumbers } = await import("./odsRowNumbers.ts");
        await correctOdsRowNumbers(fichier, sheets, anomalies);
      } catch {
        // Keep the imported data and original row numbers if the optional lookup fails.
      }
    }

    return { impactEspece: { ...EMPTY_IMPACT_ESPECE, ...description }, anomalies };
  } catch (error) {
    // The file itself is unusable — not a spreadsheet, or without any espèce sheet. There is no
    // line to point at, so the whole file becomes a single anomaly.
    return {
      impactEspece: EMPTY_IMPACT_ESPECE,
      anomalies: [
        ...anomalies,
        { message: error instanceof Error ? error.message : "le fichier n’a pas pu être lu" },
      ],
    };
  }
}
