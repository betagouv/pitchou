import { SaxesParser } from "saxes";
import type { SheetCellRawContent, SheetRawContent, SheetRowRawContent } from "@odfjs/odfjs";
import { PrescriptionImportError } from "./errors.ts";

export function tooComplex() {
  return new PrescriptionImportError(
    "Le tableur est trop complexe à traiter. Copiez les prescriptions dans un nouveau fichier à partir du modèle ou répartissez-les dans plusieurs fichiers.",
  );
}

function repeat(value: string | undefined) {
  if (value === undefined) return 1;
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count < 1) throw new TypeError();
  return count;
}

function startCell(attributes: Record<string, string>, depth: number) {
  const type = attributes["office:value-type"] as SheetCellRawContent["type"];
  return {
    type,
    depth,
    copies: repeat(attributes["table:number-columns-repeated"]),
    value: attributes[type === "date" ? "office:date-value" : "office:value"],
    text: "",
    inParagraph: false,
  };
}

export function firstSheetParser() {
  const parser = new SaxesParser({ xmlns: false });
  const rows: SheetRawContent = [];
  let depth = 0;
  let sheet: "before" | "first" | "done" = "before";
  let row: SheetRowRawContent | undefined;
  let column = 0;
  let cell: ReturnType<typeof startCell> | undefined;
  let remainingCells = 250_000;
  let remainingCharacters = 64 * 1024 * 1024;

  parser.on("doctype", () => {
    throw new TypeError();
  });
  parser.on("opentag", ({ name, attributes }) => {
    if (++depth > 64) throw tooComplex();
    if (sheet === "done") return;
    if (name === "table:table") {
      if (sheet === "first") throw new TypeError();
      sheet = "first";
    }
    if (sheet !== "first") return;
    if (name === "table:table-row") {
      if (row) throw new TypeError();
      row = [];
      column = 0;
    } else if (row && name === "table:covered-table-cell") {
      column += repeat(attributes["table:number-columns-repeated"]);
    } else if (row && name === "table:table-cell") {
      if (cell) throw new TypeError();
      cell = startCell(attributes, depth);
    } else if (cell?.type === "string" && name === "text:p" && depth === cell.depth + 1) {
      // Only direct paragraphs are cell content. Annotations can also contain paragraphs.
      cell.inParagraph = true;
      if (cell.text) cell.text += "\n";
    } else if (cell?.inParagraph && name === "text:line-break") {
      cell.text += "\n";
    }
  });

  function appendText(value: string) {
    if (cell?.inParagraph) cell.text += value;
  }
  parser.on("text", appendText);
  parser.on("cdata", appendText);

  parser.on("closetag", ({ name }) => {
    depth--;
    if (sheet !== "first") return;
    if (cell && name === "text:p" && depth === cell.depth) cell.inParagraph = false;
    if (name === "table:table-cell" && row && cell) {
      const { type, copies } = cell;
      const value = type === "string" ? cell.text.trim() : cell.value;
      // Leave empty runs sparse, especially LibreOffice's trailing blank columns.
      if (value) {
        remainingCharacters -= copies * value.length;
        if (column + copies > remainingCells || remainingCharacters < 0) throw tooComplex();
        for (let i = 0; i < copies; i++) row[column + i] = { type, value };
      }
      column += copies;
      cell = undefined;
    }
    if (name === "table:table-row" && row) {
      if (row.length > 0) {
        // odfjs visits the header columns for every non-empty row.
        remainingCells -= Math.max(row.length, rows[0]?.length ?? 0);
        if (remainingCells < 0) throw tooComplex();
        rows.push(row);
      }
      row = undefined;
    }
    if (name === "table:table") sheet = "done";
  });
  return { parser, rows };
}
