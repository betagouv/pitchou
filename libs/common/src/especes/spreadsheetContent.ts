import type { SheetRawContent } from "@odfjs/odfjs";
import type { ClassificationEtreVivant } from "@pitchou/types/especes.d.ts";
import type { OiseauAtteintOds_V1 } from "@pitchou/types/especesFichierOds.d.ts";
import type { Range } from "xlsx";
import { isClassif } from "./classification.ts";

type RawSheet = { name: string; rows: SheetRawContent; firstRow: number };
type SpeciesSheet = {
  name: string;
  rows: SheetRawContent;
  headerRow: number;
  cdRefColumn: number;
  priority: number;
};

class SpreadsheetLimitError extends TypeError {}

function countCells({ s: start, e: end }: Range): number {
  // Excel worksheets have at most 1,048,576 rows and 16,384 columns.
  const height = end.r - start.r + 1;
  const width = end.c - start.c + 1;
  if (
    start.r < 0 ||
    start.c < 0 ||
    end.r >= 1_048_576 ||
    end.c >= 16_384 ||
    height < 1 ||
    width < 1 ||
    !Number.isSafeInteger(height * width)
  ) {
    throw new TypeError("Le tableur contient une plage de cellules invalide.");
  }
  return height * width;
}

export function isODSFile(file: ArrayBuffer): boolean {
  const start = new Uint8Array(file.slice(0, 100));
  return new TextDecoder("latin1").decode(start).includes("opendocument.spreadsheet");
}

async function getXLSXTableRawContent(file: ArrayBuffer): Promise<RawSheet[]> {
  const XLSX = await import("xlsx");
  // Species imports only use typed values. Skip the display strings for every cell.
  const workbook = XLSX.read(file, {
    type: "array",
    cellDates: true,
    cellText: false,
    cellHTML: false,
  });
  // Count every position the conversion will visit, including blanks in sparse sheets.
  let remainingCells = 250_000;
  const sheets = workbook.SheetNames.map((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const range = sheet["!ref"] ? XLSX.utils.decode_range(sheet["!ref"]) : undefined;
    if (range) {
      remainingCells -= countCells(range);
      if (remainingCells < 0) {
        throw new SpreadsheetLimitError(
          "Le classeur dépasse la limite de 250 000 cellules, toutes feuilles confondues.",
        );
      }
    }
    return { sheetName, sheet, range };
  });

  return sheets.map(({ sheetName, sheet, range }) => {
    const rows: SheetRawContent = [];
    if (range) {
      for (let r = range.s.r; r <= range.e.r; r++) {
        const row: SheetRawContent[number] = [];
        for (let c = range.s.c; c <= range.e.c; c++) {
          const spreadsheetCell = sheet[XLSX.utils.encode_cell({ r, c })];
          row.push({
            value: spreadsheetCell ? spreadsheetCell.v : "",
            type: spreadsheetCell && spreadsheetCell.t !== "z" ? spreadsheetCell.t : "string",
          });
        }
        rows.push(row);
      }
    }
    return { name: sheetName, rows, firstRow: (range?.s.r ?? 0) + 1 };
  });
}

async function readSheets(file: ArrayBuffer): Promise<RawSheet[]> {
  if (!isODSFile(file)) return getXLSXTableRawContent(file);
  const { getODSTableRawContent } = await import("@odfjs/odfjs");
  const tables = await getODSTableRawContent(file);
  return Array.from(tables, ([name, rows]) => ({ name, rows, firstRow: 1 }));
}

export async function readSpeciesSheets(file: ArrayBuffer) {
  const sheets = new Map<ClassificationEtreVivant, SpeciesSheet>();
  for (const { name, rows, firstRow } of await readSheets(file)) {
    const normalized = name.trim().toLowerCase();
    const classification = normalized === "faune_non-oiseau" ? "faune non-oiseau" : normalized;
    if (!isClassif(classification)) continue;

    // Prefer the standard tab, then its legacy spelling, before accepting variants.
    const priority = name === classification ? 0 : name === "faune_non-oiseau" ? 1 : 2;
    const selected = sheets.get(classification);
    if (selected && selected.priority <= priority) continue;

    const headerIndex = rows.findIndex((row) => row.some(isCdRef));
    if (headerIndex < 0) continue;
    const content = rows.slice(headerIndex);
    const header = content[0];
    // odfjs keeps the last value when several columns have the same name.
    const exact = header.findLastIndex(({ value }) => value === "CD_REF");
    const column = exact >= 0 ? exact : header.findLastIndex(isCdRef);
    if (!content.some((row, index) => index > 0 && hasCdRef(row, column))) continue;
    if (exact < 0) {
      content[0] = [...header];
      content[0][column] = { ...header[column], value: "CD_REF" };
    }
    sheets.set(classification, {
      name,
      rows: content,
      headerRow: firstRow + headerIndex,
      cdRefColumn: column,
      priority,
    });
  }
  return sheets;
}

function isCdRef({ value }: SheetRawContent[number][number]) {
  return String(value).trim() === "CD_REF";
}

function hasCdRef(row: SheetRawContent[number], column: number) {
  return String(row[column]?.value ?? "").trim() !== "";
}

// The bird sheet includes all the fields used for fauna and flora as well.
const importFields = new Set<string>([
  "CD_REF",
  "nombre individus",
  "surface habitat détruit",
  "code activité",
  "identifiant pitchou activité",
  "nids",
  "œufs",
  "code méthode",
  "code transport",
] satisfies (keyof OiseauAtteintOds_V1)[]);

/** odfjs visits every header column for every row, even when the row is empty. */
export function speciesRowsForImport({ rows, headerRow, cdRefColumn }: SpeciesSheet) {
  const columns = new Map<string, number>();
  rows[0].forEach(({ value }, index) => {
    // Keep the last occurrence, just like sheetRawContentToObjects.
    if (typeof value === "string" && importFields.has(value)) columns.set(value, index);
  });
  const indexes = Array.from(columns.values());
  const selected: SheetRawContent = [indexes.map((index) => rows[0][index])];
  const lineNumbers: number[] = [];
  const emptyCell = { type: "string", value: "" } as const;
  for (let index = 1; index < rows.length; index++) {
    const row = rows[index];
    if (!hasCdRef(row, cdRefColumn)) continue;
    selected.push(indexes.map((column) => row[column] ?? emptyCell));
    lineNumbers.push(headerRow + index);
  }
  return { rows: selected, lineNumbers };
}

export async function assertSpeciesSpreadsheet(
  file: ArrayBuffer,
  expectedFormat?: "ods" | "xlsx",
): Promise<void> {
  if (expectedFormat) {
    const { checkSpreadsheetFormat } = await import("./spreadsheetFormat.ts");
    await checkSpreadsheetFormat(file, expectedFormat);
  }
  let sheets;
  try {
    sheets = await readSpeciesSheets(file);
  } catch (error) {
    if (error instanceof SpreadsheetLimitError) throw error;
    throw new TypeError("Le fichier n'est pas un tableur ODS ou XLSX valide.", { cause: error });
  }
  if (sheets.size === 0) {
    throw new TypeError("Le tableur ne contient pas de feuille d'espèces Pitchou valide.");
  }
}
