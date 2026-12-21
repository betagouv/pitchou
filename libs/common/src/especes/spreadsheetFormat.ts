import { Uint8ArrayReader, ZipReader, type FileEntry } from "@zip.js/zip.js";
import { SaxesParser } from "saxes";
import { maxSpeciesFileBytes } from "./spreadsheetLimits.ts";

const odsType = "application/vnd.oasis.opendocument.spreadsheet";
const xlsxType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml";
const contentTypesNamespace = "http://schemas.openxmlformats.org/package/2006/content-types";

// SheetJS also accepts other Excel formats, including macro-enabled workbooks.
// Check the package declaration before asking it to read the species sheets.
export async function checkSpreadsheetFormat(file: ArrayBuffer, expected: "ods" | "xlsx") {
  const zip = new ZipReader(new Uint8ArrayReader(new Uint8Array(file)));
  try {
    const names = new Set<string>();
    let mime: FileEntry | undefined;
    let types: FileEntry | undefined;
    for await (const entry of zip.getEntriesGenerator()) {
      if (entry.directory) continue;
      const name = entry.filename.toLowerCase();
      if (names.has(name)) throw new TypeError();
      names.add(name);
      if (entry.filename === "mimetype") mime = entry;
      if (entry.filename === "[Content_Types].xml") types = entry;
    }

    if (expected === "ods") {
      if (!mime || types || !names.has("content.xml")) throw new TypeError();
      let value = "";
      await readEntryText(mime, odsType.length, (text) => {
        value += text;
      });
      if (value !== odsType) throw new TypeError();
    } else {
      if (!types || mime || names.has("meta-inf/manifest.xml") || names.has("objectdata.xml")) {
        throw new TypeError();
      }
      const workbook = await xlsxWorkbookPart(types);
      if (!names.has(workbook)) throw new TypeError();
    }
  } catch (cause) {
    throw new TypeError(
      `Le fichier n'est pas un tableur ${expected.toUpperCase()} valide. Enregistrez-le au format ODS ou XLSX puis sélectionnez-le à nouveau.`,
      { cause },
    );
  } finally {
    await zip.close();
  }
}

async function xlsxWorkbookPart(types: FileEntry) {
  const parser = new SaxesParser({ xmlns: true });
  let workbook: string | undefined;
  let xmlDefault: string | undefined;
  let depth = 0;
  parser.on("doctype", () => {
    throw new TypeError();
  });
  parser.on("opentag", ({ local, uri, attributes }) => {
    depth++;
    if (uri !== contentTypesNamespace) throw new TypeError();
    if (depth === 1 && local === "Types") return;
    const type = attributes.ContentType?.value;
    if (depth !== 2 || !type) throw new TypeError();
    // SheetJS writes a default binary type even in a plain XLSX file.
    if (local === "Default") {
      if (attributes.Extension?.value.toLowerCase() === "xml") {
        if (xmlDefault) throw new TypeError();
        xmlDefault = type;
      }
      return;
    }
    const part = attributes.PartName?.value.replace(/^\//u, "").toLowerCase();
    if (local !== "Override" || !part || /macroEnabled|vbaProject|template\.main/iu.test(type)) {
      throw new TypeError();
    }
    if (type !== xlsxType) {
      if (part === "xl/workbook.xml") throw new TypeError();
      return;
    }
    if (workbook || !part.endsWith(".xml")) throw new TypeError();
    workbook = part;
  });
  parser.on("closetag", () => {
    depth--;
  });
  await readEntryText(types, maxSpeciesFileBytes, (text) => parser.write(text));
  parser.close();
  if (workbook) return workbook;
  // SheetJS falls back to this path when no override names the workbook.
  if (xmlDefault === xlsxType) return "xl/workbook.xml";
  throw new TypeError();
}

export async function readEntryText(
  entry: FileEntry,
  limit: number,
  consume: (text: string) => void,
) {
  if (entry.encrypted || entry.uncompressedSize > limit) throw new TypeError();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  await entry.getData(
    new WritableStream<Uint8Array>({
      write(chunk) {
        bytes += chunk.length;
        if (bytes > entry.uncompressedSize) throw new TypeError();
        consume(decoder.decode(chunk, { stream: true }));
      },
    }),
    { checkSignature: true, useWebWorkers: false },
  );
  if (bytes !== entry.uncompressedSize) throw new TypeError();
  consume(decoder.decode());
}
