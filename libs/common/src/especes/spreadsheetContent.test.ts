import { expect, it } from "vitest";
import * as XLSX from "xlsx";
import { assertSpeciesSpreadsheet } from "./spreadsheetContent.ts";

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
