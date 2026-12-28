import { addAbortSignal } from "node:stream";
import { arrayBuffer } from "node:stream/consumers";
import type { Knex } from "knex";

import { parseFichierEspecesImpactees } from "@pitchou/common/impact_espece/parseFichierEspecesImpactees.ts";

import { directDatabaseConnection } from "../../database.ts";
import { loadEspeceByCD_REF } from "../../especeProtegee.ts";
import { getReferentielTypeImpactMethodeMoyenDePoursuite } from "../../referentielTypeImpactMethodeMoyenDePoursuite.ts";
import { getFile } from "../file.ts";
import { fileKey, getObject } from "../../objectStorage.ts";

import type { FileId } from "@pitchou/types/database/public/File.ts";
import type { AnomalieFichierEspeces } from "@pitchou/types/especesImpact.d.ts";

const MEDIA_TYPES_TABLEUR = new Set([
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

export type PreparedImpactFile = Partial<
  Awaited<ReturnType<typeof parseFichierEspecesImpactees>>
> & {
  anomalies: AnomalieFichierEspeces[];
  unavailable?: "metadata" | "storage";
};

// Allow large files to keep streaming while bytes are arriving.
async function* readSpreadsheet(fileId: FileId, expectedSize: number) {
  const idle = new AbortController();
  const timer = setTimeout(() => idle.abort(), 60_000);
  try {
    const { body, contentLength } = await getObject(fileKey(fileId), idle.signal);
    try {
      if (contentLength !== undefined && contentLength !== expectedSize)
        throw new Error("Unexpected spreadsheet size");
      let received = 0;
      for await (const chunk of addAbortSignal(idle.signal, body)) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        if (bytes.length > 0) timer.refresh();
        received += bytes.length;
        if (received > expectedSize) throw new Error("Unexpected spreadsheet size");
        yield bytes;
      }
      if (received !== expectedSize) throw new Error("Incomplete spreadsheet");
    } finally {
      body.destroy();
    }
  } finally {
    clearTimeout(timer);
  }
}

// Read and parse before dossier writes acquire the shared access lock.
export async function prepareImpactEspeceFile(
  fileId: FileId,
  databaseConnection: Knex.Transaction | Knex = directDatabaseConnection,
): Promise<PreparedImpactFile> {
  const fichier = await getFile(fileId, databaseConnection);
  if (!fichier) {
    return {
      unavailable: "metadata",
      anomalies: [{ message: "le fichier espèces impactées est introuvable" }],
    };
  }
  if (!fichier.media_type || !MEDIA_TYPES_TABLEUR.has(fichier.media_type)) {
    return {
      anomalies: [
        {
          message: `le fichier « ${fichier.name} » n’est ni un .ods ni un .xlsx : il n’a pas pu être lu`,
        },
      ],
    };
  }

  // Database failures must abort the transaction, not become file anomalies.
  const especeByCD_REF = await loadEspeceByCD_REF(databaseConnection);
  const referentiel = await getReferentielTypeImpactMethodeMoyenDePoursuite(databaseConnection);

  let content: ArrayBuffer;
  try {
    content = await arrayBuffer(readSpreadsheet(fileId, Number(fichier.size)));
  } catch {
    return {
      unavailable: "storage",
      anomalies: [
        { message: "le fichier espèces impactées n’a pas pu être lu depuis le stockage" },
      ],
    };
  }

  try {
    return await parseFichierEspecesImpactees(content, especeByCD_REF, referentiel);
  } catch (error) {
    return {
      anomalies: [
        {
          message: `le fichier espèces impactées n’a pas pu être importé : ${
            error instanceof Error ? error.message : String(error)
          }`,
        },
      ],
    };
  }
}
