import { expect, test } from "vitest";
import * as XLSX from "xlsx";
import { tableToOds } from "./spreadsheet.ts";

test("ODS batches preserve every row, type and literal text across chunk boundaries", async () => {
  const table = Array.from({ length: 1300 }, (_, i) => [
    i,
    "00123",
    "=A1+1",
    'Été & <test> "🦉"',
    "deux  mots\nligne",
    "a\tb",
  ]);
  const workbook = XLSX.read(await tableToOds(table), { type: "array" });
  expect(workbook.SheetNames).toEqual(["Dossiers"]);
  const sheet = workbook.Sheets.Dossiers;
  expect(XLSX.utils.sheet_to_json(sheet, { header: 1 })).toEqual(table);
  expect(sheet.C1300.f).toBeUndefined();
});

test("ODS preserves leading and consecutive line breaks and replaces invalid XML characters", async () => {
  const values = ["\r\nHello", "\n\nÉté\n", "a\rb\r\nc", "a\u0000b\u000Bc", "  début \n fin  "];
  const workbook = XLSX.read(await tableToOds([values]), { type: "array" });
  expect(XLSX.utils.sheet_to_json(workbook.Sheets.Dossiers, { header: 1 })).toEqual([
    ["\nHello", "\n\nÉté\n", "a\nb\nc", "a�b�c", "  début \n fin  "],
  ]);
});
