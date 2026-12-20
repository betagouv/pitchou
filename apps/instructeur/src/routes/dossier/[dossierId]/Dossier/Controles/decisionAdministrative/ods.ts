import { BlobReader, ZipReader, type FileEntry } from "@zip.js/zip.js";
import { sheetRawContentToObjects } from "@odfjs/odfjs";
import { PrescriptionImportError } from "./errors.ts";
import { firstSheetParser, tooComplex } from "./sheet.ts";

// Only content.xml is inflated. Pictures and other embedded files stay on disk.
const maxXmlBytes = 64 * 1024 * 1024;

class OdsReader extends BlobReader {
  override readUint8Array(offset: number, length: number) {
    // zip.js requests the entire central directory in a single read.
    if (length > 8 * 1024 * 1024) throw tooComplex();
    return super.readUint8Array(offset, length);
  }
}

async function findContent(zip: ZipReader<Blob>) {
  let content: FileEntry | undefined;
  let entries = 0;
  for await (const entry of zip.getEntriesGenerator()) {
    if (++entries > 4096) throw tooComplex();
    if (entry.filename !== "content.xml") continue;
    if (content || entry.directory || entry.encrypted) throw new TypeError();
    content = entry;
  }
  if (!content) throw new TypeError();
  return content;
}

async function readSheet(content: FileEntry) {
  if (content.uncompressedSize > maxXmlBytes) throw tooComplex();
  const { parser, rows } = firstSheetParser();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const extraction = new AbortController();
  let bytes = 0;
  let lastYield = performance.now();
  await content.getData(
    new WritableStream<Uint8Array>({
      async write(chunk) {
        try {
          bytes += chunk.byteLength;
          if (bytes > maxXmlBytes) throw tooComplex();
          parser.write(decoder.decode(chunk, { stream: true }));
        } catch (cause) {
          // Otherwise closing the ZIP stream can mask a parser error on the last chunk.
          extraction.abort(cause);
          throw cause;
        }
        // Give the browser a chance to paint during long imports.
        if (performance.now() - lastYield > 16) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 0);
          });
          lastYield = performance.now();
        }
      },
    }),
    { checkSignature: true, useWebWorkers: false, signal: extraction.signal },
  );
  parser.write(decoder.decode()).close();
  return rows;
}

export async function readPrescriptionRows(file: Blob) {
  const zip = new ZipReader(new OdsReader(file));
  try {
    const rows = await readSheet(await findContent(zip));
    return rows.length > 0 ? sheetRawContentToObjects(rows) : [];
  } catch (cause) {
    if (cause instanceof PrescriptionImportError) throw cause;
    throw new PrescriptionImportError(
      "Le fichier n'est pas un tableur ODS valide. Enregistrez-le au format ODS puis sélectionnez-le à nouveau.",
      { cause },
    );
  } finally {
    await zip.close();
  }
}
