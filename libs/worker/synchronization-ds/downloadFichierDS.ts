import ky from "ky";
import pLimit from "p-limit";

const RESPONSE_TIMEOUT_MS = 20_000;
const BODY_IDLE_TIMEOUT_MS = 60_000;

// Ky's request timeout ends at the headers. Large files can keep downloading
// as long as the stream continues to deliver bytes.
async function readFileBody(body: ReadableStream<Uint8Array>) {
  const idle = new AbortController();
  const timer = setTimeout(() => {
    idle.abort(new DOMException("Délai de téléchargement dépassé.", "TimeoutError"));
  }, BODY_IDLE_TIMEOUT_MS);
  try {
    const progress = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        if (chunk.byteLength > 0) timer.refresh();
        controller.enqueue(chunk);
      },
    });
    return await new Response(body.pipeThrough(progress, { signal: idle.signal })).arrayBuffer();
  } finally {
    clearTimeout(timer);
  }
}

async function _downloadFichierDS(
  url: string,
  expectedSize: number,
): Promise<{ mediaType: string | null; content: ArrayBuffer }> {
  if (!Number.isSafeInteger(expectedSize) || expectedSize < 0) {
    throw new Error("La taille indiquée par Démarches Numériques est invalide.");
  }
  const response = await ky.get(url, {
    headers: { "Accept-Encoding": "identity" },
    timeout: RESPONSE_TIMEOUT_MS,
    maxResponseSize: expectedSize,
  });
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw new Error("Le téléchargement n’a pas renvoyé un fichier complet.");
  }
  // Fetch decodes compressed responses, but their Content-Length counts wire bytes.
  const encoding = response.headers.get("Content-Encoding")?.toLowerCase();
  const length = response.headers.get("Content-Length");
  if (
    (!encoding || encoding === "identity") &&
    length !== null &&
    Number(length) !== expectedSize
  ) {
    await response.body.cancel();
    throw new Error("La taille du téléchargement diffère de celle du fichier.");
  }
  const content = await readFileBody(response.body);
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
