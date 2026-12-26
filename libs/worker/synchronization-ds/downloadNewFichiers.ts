import { extname } from "node:path";
import { HTTPError } from "ky";

import {
  makeFichierHash,
  storeNewFichier,
  findExistingFichiers,
} from "@pitchou/server/database/fichier.ts";

import downloadFichierDS from "./downloadFichierDS.ts";

import type { DossierDS88444, DSFile } from "@pitchou/types/demarche-numerique/apiSchema.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";
import type { Knex } from "knex";

type FichierToDownload = {
  name: string;
  url: string;
  expectedSize: number;
  media_type: string | null;
  demarche_numerique_checksum: string | null;
  demarche_numerique_created_at: Date | null;
};

const openDocumentTypes = new Map([
  [".odt", "application/vnd.oasis.opendocument.text"],
  [".ott", "application/vnd.oasis.opendocument.text-template"],
  [".ods", "application/vnd.oasis.opendocument.spreadsheet"],
  [".ots", "application/vnd.oasis.opendocument.spreadsheet-template"],
  [".odp", "application/vnd.oasis.opendocument.presentation"],
  [".otp", "application/vnd.oasis.opendocument.presentation-template"],
  [".odg", "application/vnd.oasis.opendocument.graphics"],
  [".otg", "application/vnd.oasis.opendocument.graphics-template"],
  [".odf", "application/vnd.oasis.opendocument.formula"],
  [".odm", "application/vnd.oasis.opendocument.text-master"],
  [".odb", "application/vnd.oasis.opendocument.database"],
  [".odi", "application/vnd.oasis.opendocument.image"],
  [".odc", "application/vnd.oasis.opendocument.chart"],
  [".otf", "application/vnd.oasis.opendocument.formula-template"],
  [".oth", "application/vnd.oasis.opendocument.text-web"],
]);

/**
 * Workaround for https://github.com/demarches-simplifiees/demarches-simplifiees.fr/issues/11175
 */
function demarcheNumeriqueContentTypeToActualMediaType({
  contentType,
  filename,
}: Pick<DSFile, "contentType" | "filename">): string {
  const extension = extname(filename);

  if (contentType === "application/zip") {
    const type = openDocumentTypes.get(extension);
    if (type) return type;
  }

  return contentType;
}

// Limit the bytes buffered together, never the size of an individual file.
function* downloadBatches(candidates: { number: number; fichier: FichierToDownload }[]) {
  const maxBatchBytes = 128 * 1024 * 1024;
  let batch: typeof candidates = [];
  let bytes = 0;
  for (const candidate of candidates) {
    // Invalid sizes are rejected before the downloader reads any bytes.
    const size = candidate.fichier.expectedSize || 0;
    if (batch.length === 5 || (batch.length > 0 && bytes + size > maxBatchBytes)) {
      yield batch;
      batch = [];
      bytes = 0;
    }
    batch.push(candidate);
    bytes += size;
  }
  if (batch.length > 0) yield batch;
}

export default async function downloadNewFichiers(
  candidateFichiers: Map<DossierDS88444["number"], DSFile[]>,
  transaction?: Knex.Transaction | Knex,
): Promise<Map<DossierDS88444["number"], FileId[]>> {
  const candidateFichiersDB: Map<DossierDS88444["number"], FichierToDownload[]> = new Map(
    [...candidateFichiers].map(([number, fichiers]): [number, FichierToDownload[]] => [
      number,
      fichiers.map(({ filename, contentType, checksum, createdAt, url, byteSizeBigInt }) => ({
        name: filename,
        expectedSize: /^\d+$/u.test(byteSizeBigInt) ? Number(byteSizeBigInt) : NaN,
        media_type: demarcheNumeriqueContentTypeToActualMediaType({ filename, contentType }),
        demarche_numerique_checksum: checksum,
        demarche_numerique_created_at: new Date(createdAt),
        url,
      })),
    ]),
  );

  const fichiersAlreadyInDB = await findExistingFichiers(
    [...candidateFichiersDB.values()].flat(),
    transaction,
  );

  const fichierIdByHashAlreadyInDB = new Map(
    fichiersAlreadyInDB.map((f) => [makeFichierHash(f), f.id]),
  );

  const fichiersToDownload: typeof candidateFichiersDB = new Map(
    [...candidateFichiersDB]
      .map(([number, fichiers]): [number, FichierToDownload[]] => [
        number,
        fichiers.filter((f) => !fichierIdByHashAlreadyInDB.has(makeFichierHash(f))),
      ])
      .filter(([, fichiers]) => fichiers.length > 0),
  );

  const downloadCandidates = [...fichiersToDownload].flatMap(([number, fichiers]) =>
    fichiers.map((fichier) => ({ number, fichier })),
  );
  const newFichiersByDossier = new Map<DossierDS88444["number"], FileId[]>();
  let storedCount = 0;
  // Serialize storage calls sharing the transaction.
  for (const batch of downloadBatches(downloadCandidates)) {
    const downloadedFichiers = await Promise.all(
      batch.map(async ({ number, fichier }) => ({
        number,
        fichier,
        buffer: await downloadFichier(fichier),
      })),
    );
    for (const { number, fichier, buffer } of downloadedFichiers) {
      if (!buffer) continue;
      const fileId = await storeFichier(fichier, buffer, transaction);
      if (fileId === undefined) continue;
      storedCount++;
      const fileIds = newFichiersByDossier.get(number) ?? [];
      fileIds.push(fileId);
      newFichiersByDossier.set(number, fileIds);
    }
  }

  if (downloadCandidates.length > 0) {
    console.info("Fichiers téléchargés et stockés", storedCount, "/", downloadCandidates.length);
  }
  const fichiersByDossier = new Map<DossierDS88444["number"], FileId[]>();
  for (const [dossierNumber, candidates] of candidateFichiersDB) {
    const fichierIdsAlreadyInDB = candidates
      .map((c) => fichierIdByHashAlreadyInDB.get(makeFichierHash(c)))
      .filter((id): id is FileId => id !== undefined);

    const newFichierIds = newFichiersByDossier.get(dossierNumber) ?? [];

    const allIds = [...fichierIdsAlreadyInDB, ...newFichierIds];

    if (allIds.length > 0) fichiersByDossier.set(dossierNumber, allIds);
  }

  return fichiersByDossier;
}

async function downloadFichier({ url, expectedSize }: FichierToDownload) {
  try {
    const { content } = await downloadFichierDS(url, expectedSize);
    return Buffer.from(content);
  } catch (err) {
    if (err instanceof HTTPError) {
      console.error("Échec du téléchargement d’un fichier, code HTTP", err.response.status);
    } else if (err instanceof Error && err.name === "TimeoutError") {
      console.error("Délai dépassé pendant le téléchargement d’un fichier.");
    } else {
      console.error("Échec du téléchargement d’un fichier.");
    }
  }
}

async function storeFichier(
  fichier: FichierToDownload,
  buffer: Buffer,
  transaction?: Knex.Transaction | Knex,
) {
  const { demarche_numerique_checksum, demarche_numerique_created_at, media_type, name } = fichier;
  try {
    const insertedFichier = await storeNewFichier(
      {
        name,
        content: buffer,
        media_type,
        demarche_numerique_checksum,
        demarche_numerique_created_at,
      },
      transaction,
    );
    return insertedFichier.id;
  } catch {
    console.error("Échec du stockage d’un fichier.");
  }
}
