import { extname } from "node:path";
import { HTTPError } from "ky";

import { makeFichierHash, storeNewFichier } from "@pitchou/server/database/fichier.ts";
import { findCachedFichiers } from "./downloadNewFichiers/cache.ts";
import type { FichierRelation } from "./downloadNewFichiers/links.ts";

import { markIncompleteImport, trackNewImport } from "./importTransaction.ts";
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
function fileMetadata({ filename, contentType, byteSizeBigInt, checksum }: DSFile) {
  const documentType =
    contentType === "application/zip" ? openDocumentTypes.get(extname(filename)) : undefined;
  return {
    name: filename,
    expectedSize: /^\d+$/u.test(byteSizeBigInt) ? Number(byteSizeBigInt) : NaN,
    media_type: documentType ?? contentType,
    demarche_numerique_checksum: checksum,
  };
}

export function attachmentKey(number: number, file: DSFile | FichierToDownload) {
  const metadata = "filename" in file ? fileMetadata(file) : file;
  if (!metadata.demarche_numerique_checksum) return;
  return JSON.stringify([number, makeFichierHash(metadata), metadata.expectedSize]);
}

// Limit the bytes buffered together, never the size of an individual file.
function* downloadBatches(candidates: { number: number; copies: FichierToDownload[] }[]) {
  const maxBatchBytes = 128 * 1024 * 1024;
  let batch: typeof candidates = [];
  let bytes = 0;
  for (const candidate of candidates) {
    // Invalid sizes are rejected before the downloader reads any bytes.
    const size = candidate.copies[0].expectedSize || 0;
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
  relation?: FichierRelation,
): Promise<Map<DossierDS88444["number"], FileId[]>> {
  const candidateFichiersDB: Map<DossierDS88444["number"], FichierToDownload[]> = new Map(
    [...candidateFichiers].map(([number, fichiers]): [number, FichierToDownload[]] => [
      number,
      fichiers.map((file) => ({
        ...fileMetadata(file),
        demarche_numerique_created_at: new Date(file.createdAt),
        url: file.url,
      })),
    ]),
  );

  const cachedId = await findCachedFichiers(candidateFichiersDB, transaction, relation);

  const downloadCandidates = [...candidateFichiersDB].flatMap(([number, fichiers]) => {
    const missing = fichiers.filter((f) => cachedId(number, f) === undefined);
    const groups = Map.groupBy(missing, (file) =>
      relation === "attachment" ? (attachmentKey(number, file) ?? file) : file,
    );
    return [...groups.values()].map((copies) => ({ number, copies }));
  });
  const newFichiersByDossier = new Map<DossierDS88444["number"], FileId[]>();
  let storedCount = 0;
  // Serialize storage calls sharing the transaction.
  for (const batch of downloadBatches(downloadCandidates)) {
    const downloadedFichiers = await Promise.all(
      batch.map(async ({ number, copies }) => ({
        number,
        copies,
        buffer: await downloadCopies(copies),
      })),
    );
    for (const { number, copies, buffer } of downloadedFichiers) {
      if (!buffer) continue;
      const fileId = await storeFichier(copies[0], buffer, transaction);
      if (fileId === undefined) continue;
      storedCount++;
      const fileIds = newFichiersByDossier.get(number) ?? [];
      // One stored file, but the completeness check counts every field occurrence.
      for (let i = 0; i < copies.length; i++) fileIds.push(fileId);
      newFichiersByDossier.set(number, fileIds);
    }
  }

  if (downloadCandidates.length > 0) {
    console.info("Fichiers téléchargés et stockés", storedCount, "/", downloadCandidates.length);
    if (transaction && storedCount < downloadCandidates.length) markIncompleteImport(transaction);
  }
  const fichiersByDossier = new Map<DossierDS88444["number"], FileId[]>();
  for (const [dossierNumber, candidates] of candidateFichiersDB) {
    const fichierIdsAlreadyInDB = candidates
      .map((c) => cachedId(dossierNumber, c))
      .filter((id): id is FileId => id !== undefined);

    const newFichierIds = newFichiersByDossier.get(dossierNumber) ?? [];

    const allIds = [...fichierIdsAlreadyInDB, ...newFichierIds];

    if (allIds.length > 0) fichiersByDossier.set(dossierNumber, allIds);
  }

  return fichiersByDossier;
}

async function downloadCopies(copies: FichierToDownload[]) {
  for (const url of new Set(copies.map((file) => file.url))) {
    const buffer = await downloadFichier(url, copies[0].expectedSize);
    if (buffer) return buffer;
  }
}

async function downloadFichier(url: string, expectedSize: number) {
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
  const { url, expectedSize, ...metadata } = fichier;
  const file = { ...metadata, content: buffer };
  try {
    if (!transaction?.isTransaction) return (await storeNewFichier(file, transaction)).id;
    // Isolate rejected inserts in a savepoint, but track uploads on the outer import.
    return await transaction.transaction(async (trx) => {
      const { id } = await storeNewFichier(file, trx);
      trackNewImport(transaction, id);
      return id;
    });
  } catch (error) {
    // Only PostgreSQL data exceptions (SQLSTATE class 22) are local to the file.
    if (
      error instanceof Error &&
      "severity" in error &&
      "code" in error &&
      !String(error.code).startsWith("22")
    )
      throw error;
    console.error("Échec du stockage d’un fichier.");
  }
}
