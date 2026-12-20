import type { getODSTableRawContent } from "@odfjs/odfjs";
import type { Range } from "xlsx";

export type TableRawContent = Awaited<ReturnType<typeof getODSTableRawContent>>;
type SheetRawContent = TableRawContent extends Map<string, infer V> ? V : never;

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

function isODSFile(file: ArrayBuffer): boolean {
  const start = new Uint8Array(file.slice(0, 100));
  return new TextDecoder("latin1").decode(start).includes("opendocument.spreadsheet");
}

async function getXLSXTableRawContent(file: ArrayBuffer): Promise<TableRawContent> {
  const XLSX = await import("xlsx");
  const workbook = XLSX.read(file, { type: "array", cellDates: true });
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

  const tableMap: TableRawContent = new Map();
  for (const { sheetName, sheet, range } of sheets) {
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
    tableMap.set(sheetName, rows);
  }
  return tableMap;
}

export async function getTableRawContent(file: ArrayBuffer): Promise<TableRawContent> {
  if (!isODSFile(file)) return getXLSXTableRawContent(file);
  const { getODSTableRawContent } = await import("@odfjs/odfjs");
  return getODSTableRawContent(file);
}

export async function assertSpeciesSpreadsheet(file: ArrayBuffer): Promise<void> {
  let tables: TableRawContent;
  try {
    tables = await getTableRawContent(file);
  } catch (error) {
    if (error instanceof SpreadsheetLimitError) throw error;
    throw new TypeError("Le fichier n'est pas un tableur ODS ou XLSX valide.", { cause: error });
  }
  const speciesSheets = new Set(["oiseau", "faune non-oiseau", "faune_non-oiseau", "flore"]);
  const hasSpeciesTable = [...tables].some(([name, rows]) => {
    if (!speciesSheets.has(name.trim().toLowerCase())) return false;
    const headerIndex = rows.findIndex((row) =>
      row.some(({ value }) => String(value).trim() === "CD_REF"),
    );
    if (headerIndex < 0) return false;
    const cdRefIndex = rows[headerIndex].findIndex(
      ({ value }) => String(value).trim() === "CD_REF",
    );
    return rows
      .slice(headerIndex + 1)
      .some((row) => String(row[cdRefIndex]?.value ?? "").trim() !== "");
  });
  if (!hasSpeciesTable) {
    throw new TypeError("Le tableur ne contient pas de feuille d'espèces Pitchou valide.");
  }
}
