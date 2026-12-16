import { unzipSync, zipSync } from "fflate";
import * as XLSX from "xlsx";

export type SpreadsheetTable = (string | number)[][];

export function tableToCsv(table: SpreadsheetTable): string {
  return (
    "\uFEFF" +
    table
      .map((row) =>
        row
          .map((value) => {
            let text = String(value);
            // CSV quoting does not prevent spreadsheet applications from evaluating formulas.
            if (typeof value === "string" && /^[\s]*[=+\-@]/u.test(text)) text = `'${text}`;
            return `"${text.replaceAll('"', '""')}"`;
          })
          .join(","),
      )
      .join("\r\n") +
    "\r\n"
  );
}

export function tableToOds(table: SpreadsheetTable): Uint8Array<ArrayBuffer> {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet(table, { dense: true }),
    "Dossiers",
  );
  // SheetJS sorts ZIP entries and applies compression to every file. ODF requires
  // the mimetype to come first, uncompressed, so package the generated parts explicitly.
  const parts = XLSX.write(workbook, { bookType: "ods", type: "buffer" });
  const { mimetype, ...files } = unzipSync(parts);
  return zipSync({ mimetype: [mimetype, { level: 0 }], ...files }, { level: 1 });
}
