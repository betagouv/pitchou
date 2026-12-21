import { expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  assertSpeciesSpreadsheet,
  readSpeciesSheets,
  speciesRowsForImport,
} from "./spreadsheetContent.ts";
import { ods } from "../impact_espece/parseFichierEspecesImpactees.fixture.ts";

it("keeps only the species fields and identified rows for object conversion", async () => {
  const notes = Array.from({ length: 250 }, (_, index) => `Note ${index}`);
  const duplicates = notes.map(() => "nombre individus");
  const file = await ods(
    ["CD_REF", ...notes, ...duplicates],
    [
      ...Array.from({ length: 500 }, () => [" ", "note"]),
      [2437, ...notes, ...duplicates.slice(1), "11-100"],
      [404404],
    ],
  );
  const sheet = (await readSpeciesSheets(file)).get("oiseau")!;
  const { rows, lineNumbers } = speciesRowsForImport(sheet);
  expect(rows).toHaveLength(3);
  expect(rows[0].map((cell) => cell.value)).toEqual(["CD_REF", "nombre individus"]);
  expect(rows[1][1].value).toBe("11-100");
  expect(lineNumbers).toEqual([502, 503]);
});

it("preserves typed XLSX values without generating display text", async () => {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ["CD_REF", "Notes", "Date"],
    [2437, "Faune & flore", 45658],
  ]);
  // Excel displays the cached formula result as 002437.
  sheet.A2.f = "2436+1";
  sheet.A2.z = "000000";
  sheet.C2.z = "yyyy-mm-dd";
  XLSX.utils.book_append_sheet(workbook, sheet, "oiseau");
  const file = XLSX.write(workbook, { type: "array", bookType: "xlsx" });

  const species = (await readSpeciesSheets(file)).get("oiseau");
  expect(species?.rows[1]).toEqual([
    { type: "n", value: 2437 },
    { type: "s", value: "Faune & flore" },
    { type: "d", value: new Date("2025-01-01T00:00:00Z") },
  ]);
});

function speciesWorkbook(bookType: XLSX.BookType) {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([["CD_REF"], [2437]]);
  XLSX.utils.book_append_sheet(workbook, sheet, "oiseau");
  return XLSX.write(workbook, { type: "array", bookType }) as ArrayBuffer;
}

it.each(["ods", "xlsx"] as const)("accepts a matching %s upload", async (format) => {
  await expect(assertSpeciesSpreadsheet(speciesWorkbook(format), format)).resolves.toBeUndefined();
});

it.each([
  ["ods", "xlsx"],
  ["xlsx", "ods"],
  ["xls", "xlsx"],
  ["xlsm", "xlsx"],
  ["xlsb", "xlsx"],
] as const)("rejects %s workbooks renamed to .%s", async (actual, expected) => {
  await expect(assertSpeciesSpreadsheet(speciesWorkbook(actual), expected)).rejects.toThrow(
    `Le fichier n'est pas un tableur ${expected.toUpperCase()} valide.`,
  );
});

function workbookWithNotes(notes: string[][]) {
  const workbook = XLSX.utils.book_new();
  for (const name of ["oiseau", "flore"]) {
    const sheet = XLSX.utils.aoa_to_sheet([["CD_REF"], [2437]]);
    // Each sheet spans 500 rows by 250 columns, including the blanks between entries.
    XLSX.utils.sheet_add_aoa(sheet, [["end"]], { origin: { r: 499, c: 249 } });
    XLSX.utils.book_append_sheet(workbook, sheet, name);
  }
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(notes), "Notes");
  return XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

it("accepts exactly 250,000 cells across species sheets and an empty tab", async () => {
  await expect(assertSpeciesSpreadsheet(workbookWithNotes([]))).resolves.toBeUndefined();
});

it("counts the extra cell on a non-species tab towards the workbook limit", async () => {
  await expect(assertSpeciesSpreadsheet(workbookWithNotes([["note"]]))).rejects.toThrow(
    "Le classeur dépasse la limite de 250 000 cellules, toutes feuilles confondues.",
  );
});
