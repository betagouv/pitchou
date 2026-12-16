import { ZipWriter, Uint8ArrayWriter, TextReader } from "@zip.js/zip.js";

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

const mimeType = "application/vnd.oasis.opendocument.spreadsheet";
const manifest = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
  <manifest:file-entry manifest:full-path="/" manifest:media-type="${mimeType}" manifest:version="1.3"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`;
const startSheet = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content office:version="1.3"
 xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
 xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
 xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">
<office:body><office:spreadsheet><table:table table:name="Dossiers">`;
const endSheet = "</table:table></office:spreadsheet></office:body></office:document-content>";

function odsCell(value: string | number): string {
  if (typeof value === "number" && Number.isFinite(value))
    return `<table:table-cell office:value-type="float" office:value="${value}"><text:p>${value}</text:p></table:table-cell>`;
  // Untrusted data is always text, including leading '=' and strings of digits.
  const text = String(value)
    .replaceAll(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "�")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll(/^ +| {2,}| +$/gmu, (spaces) => `<text:s text:c="${spaces.length}"/>`)
    .replaceAll("\t", "<text:tab/>")
    .replaceAll(/\r\n?|\n/gu, "<text:line-break/>");
  return `<table:table-cell office:value-type="string"><text:p>${text}</text:p></table:table-cell>`;
}

/** Compress the single flat worksheet in batches. Only compressed bytes accumulate,
 * and other requests can run between batches on the server. */
export async function tableToOds(table: SpreadsheetTable): Promise<Uint8Array<ArrayBuffer>> {
  const encoder = new TextEncoder();
  const zip = new ZipWriter(new Uint8ArrayWriter(), {
    useWebWorkers: false,
    // SheetJS expects local file sizes. Buffer the compressed output for each header.
    dataDescriptor: false,
    extendedTimestamp: false,
  });
  // ODF requires the mimetype to come first, uncompressed.
  await zip.add("mimetype", new TextReader(mimeType), { level: 0 });
  await zip.add("META-INF/manifest.xml", new TextReader(manifest));
  await zip.add(
    "styles.xml",
    new TextReader(
      '<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" office:version="1.3"><office:styles/></office:document-styles>',
    ),
  );
  const columns = table.reduce((max, row) => Math.max(max, row.length), 0);
  let index = 0;
  const content = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(startSheet));
      if (columns)
        controller.enqueue(
          encoder.encode(`<table:table-column table:number-columns-repeated="${columns}"/>`),
        );
    },
    pull(controller) {
      let xml = "";
      while (index < table.length && xml.length < 512 * 1024) {
        const row = table[index++];
        xml += `<table:table-row>${row.map(odsCell).join("")}</table:table-row>`;
      }
      if (index === table.length) {
        controller.enqueue(encoder.encode(xml + endSheet));
        controller.close();
      } else {
        controller.enqueue(encoder.encode(xml));
      }
    },
  });
  await zip.add("content.xml", content);
  return zip.close();
}
