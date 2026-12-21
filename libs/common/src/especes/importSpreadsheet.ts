import type {
  FauneNonOiseauAtteinteOds_V1,
  FloreAtteinteOds_V1,
  OiseauAtteintOds_V1,
} from "@pitchou/types/especesFichierOds.d.ts";
import type { DescriptionMenacesEspeces } from "@pitchou/types/especesImpact.d.ts";
import type {
  ActiviteMenancante,
  ByClassification,
  ClassificationEtreVivant,
  EspeceProtegee,
  MethodeMenancante,
  MoyenDePoursuiteMenacant,
} from "@pitchou/types/especes.d.ts";
import {
  assertSpeciesSpreadsheet,
  readSpeciesSheets,
  speciesRowsForImport,
} from "./spreadsheetContent.ts";
import { parseFaunes, parseFlores, parseOiseaux } from "./spreadsheetRows.ts";
import type { LineFile, ReportAnomalie } from "./spreadsheetRows.ts";
import type { ReferentielMaps } from "./types.ts";

export { assertSpeciesSpreadsheet };

export async function parseSpeciesSheets(
  sheets: Awaited<ReturnType<typeof readSpeciesSheets>>,
  especes: Map<EspeceProtegee["CD_REF"], EspeceProtegee>,
  maps: ReferentielMaps,
  report: ReportAnomalie,
): Promise<DescriptionMenacesEspeces> {
  const { sheetRawContentToObjects } = await import("@odfjs/odfjs");

  function filledLines<T extends { CD_REF: string }>(
    classification: ClassificationEtreVivant,
  ): LineFile<T>[] {
    const sheet = sheets.get(classification);
    if (!sheet) return [];
    const { rows, lineNumbers } = speciesRowsForImport(sheet);
    return sheetRawContentToObjects<T>(rows).flatMap((row, index) => {
      row.CD_REF = String(row.CD_REF ?? "").trim();
      return row.CD_REF ? [{ row, ligne: lineNumbers[index] }] : [];
    });
  }

  const oiseaux = filledLines<OiseauAtteintOds_V1>("oiseau");
  const faunes = filledLines<FauneNonOiseauAtteinteOds_V1>("faune non-oiseau");
  const flores = filledLines<FloreAtteinteOds_V1>("flore");

  if (oiseaux.length === 0 && faunes.length === 0 && flores.length === 0) {
    throw new Error(
      "Le fichier espèces .ods semble ne contenir aucune feuille oiseau, faune non-oiseau ou flore.",
      { cause: "format incorrect" },
    );
  }

  const description: DescriptionMenacesEspeces = Object.create(null);
  if (oiseaux.length > 0) description.oiseau = parseOiseaux(oiseaux, especes, maps, report);
  if (faunes.length > 0)
    description["faune non-oiseau"] = parseFaunes(faunes, especes, maps, report);
  if (flores.length > 0) description.flore = parseFlores(flores, especes, maps, report);
  return description;
}

/**
 * Reads a "fichier espèces impactées" file, throwing on the first thing it cannot resolve.
 */
export async function importDescriptionMenacesEspecesFromOdsArrayBuffer(
  file: ArrayBuffer,
  especes: Map<EspeceProtegee["CD_REF"], EspeceProtegee>,
  activites: ByClassification<Map<ActiviteMenancante["Identifiant Pitchou"], ActiviteMenancante>>,
  methodes: ByClassification<Map<MethodeMenancante["Code"], MethodeMenancante>>,
  moyens: ByClassification<Map<MoyenDePoursuiteMenacant["Code"], MoyenDePoursuiteMenacant>>,
): Promise<DescriptionMenacesEspeces> {
  const sheets = await readSpeciesSheets(file);
  return parseSpeciesSheets(sheets, especes, { activites, methodes, moyens }, ({ message }) => {
    throw new Error(message);
  });
}
