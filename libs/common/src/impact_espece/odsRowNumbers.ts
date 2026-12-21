import { Uint8ArrayReader, ZipReader, type FileEntry } from "@zip.js/zip.js";
import { SaxesParser } from "saxes";
import type { ClassificationEtreVivant } from "@pitchou/types/especes.d.ts";
import type { AnomalieFichierEspeces } from "@pitchou/types/especesImpact.d.ts";
import { readEntryText } from "../especes/spreadsheetFormat.ts";

type Positions = Map<string, Map<number, number>>;

// odfjs returns one row per XML element, even when LibreOffice stores a whole
// run of blank rows in that element. Only look up positions needed by warnings.
export async function correctOdsRowNumbers(
  file: ArrayBuffer,
  sheets: ReadonlyMap<ClassificationEtreVivant, { name: string }>,
  anomalies: AnomalieFichierEspeces[],
) {
  const positions: Positions = new Map();
  for (const { classification, ligne } of anomalies) {
    const name = classification && sheets.get(classification)?.name;
    if (!name || !ligne) continue;
    const rows = positions.get(name) ?? new Map<number, number>();
    rows.set(ligne, ligne);
    positions.set(name, rows);
  }
  const zip = new ZipReader(new Uint8ArrayReader(new Uint8Array(file)));
  try {
    let content: FileEntry | undefined;
    for await (const entry of zip.getEntriesGenerator()) {
      if (entry.filename !== "content.xml" || entry.directory) continue;
      if (content) throw new TypeError();
      content = entry;
    }
    if (!content) return;
    await readPositions(content, positions);
  } finally {
    await zip.close();
  }
  for (const anomaly of anomalies) {
    const name = anomaly.classification && sheets.get(anomaly.classification)?.name;
    if (!name || !anomaly.ligne) continue;
    anomaly.ligne = positions.get(name)?.get(anomaly.ligne) ?? anomaly.ligne;
  }
}

async function readPositions(content: FileEntry, positions: Positions) {
  const parser = new SaxesParser();
  let rows: Map<number, number> | undefined;
  let index = 0;
  let nextRow = 1;
  let depth = 0;
  parser.on("doctype", () => {
    throw new TypeError();
  });
  parser.on("opentag", ({ name, attributes }) => {
    if (++depth > 64) throw new TypeError();
    if (name === "table:table") {
      if (rows) throw new TypeError();
      rows = positions.get(attributes["table:name"]);
      index = 0;
      nextRow = 1;
    }
    if (!rows || name !== "table:table-row") return;
    index++;
    if (rows.has(index)) rows.set(index, nextRow);
    const repeat = attributes["table:number-rows-repeated"]?.trim() ?? "1";
    const count = Number(repeat);
    if (!/^\+?\d+$/u.test(repeat) || count < 1 || !Number.isSafeInteger(nextRow + count)) {
      throw new TypeError();
    }
    nextRow += count;
  });
  parser.on("closetag", ({ name }) => {
    depth--;
    if (name === "table:table") rows = undefined;
  });
  // Match the prescription reader's ceiling for this optional XML pass.
  await readEntryText(content, 64 * 1024 * 1024, (text) => parser.write(text));
  parser.close();
}
