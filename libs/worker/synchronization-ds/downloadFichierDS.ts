import ky from "ky";
import pLimit from "p-limit";

// ms
const TIMEOUT_DELAY = 20 * 1000;

async function _downloadFichierDS(
  url: string,
): Promise<{ mediaType: string | null; content: ArrayBuffer }> {
  const response = await ky.get(url, { timeout: TIMEOUT_DELAY });
  return {
    mediaType: response.headers.get("Content-Type"),
    content: await response.arrayBuffer(),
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
): Promise<{ mediaType: string | null; content: ArrayBuffer }> {
  return concurrencyLimit(() => _downloadFichierDS(url));
}
