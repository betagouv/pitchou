import ky from "ky";
import pLimit from "p-limit";

// ms
const TIMEOUT_DELAY = 20 * 1000;

async function _downloadFichierDS(
  url: string,
  expectedSize: number,
): Promise<{ mediaType: string | null; content: ArrayBuffer }> {
  if (!Number.isSafeInteger(expectedSize) || expectedSize < 0) {
    throw new Error("La taille indiquée par Démarches Numériques est invalide.");
  }
  const response = await ky.get(url, { timeout: TIMEOUT_DELAY, maxResponseSize: expectedSize });
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw new Error("Le téléchargement n’a pas renvoyé un fichier complet.");
  }
  const content = await response.arrayBuffer();
  if (content.byteLength !== expectedSize) {
    throw new Error("La taille du téléchargement diffère de celle du fichier.");
  }
  return {
    mediaType: response.headers.get("Content-Type"),
    content,
  };
}

/**
 * In order not to overload DS, we limit the number of simultaneous downloads
 * A small number is more accommodating for DS,
 * but reduces our performance
 * A large number increases our parallelism and probably our performance (up to a limit),
 * but overloads DS more
 *
 */
const MAX_SIMULTANEOUS_DOWNLOADS = 6;
const concurrencyLimit = pLimit(MAX_SIMULTANEOUS_DOWNLOADS);

export default function downloadFichierDS(
  url: string,
  expectedSize: number,
): Promise<{ mediaType: string | null; content: ArrayBuffer }> {
  return concurrencyLimit(() => _downloadFichierDS(url, expectedSize));
}
