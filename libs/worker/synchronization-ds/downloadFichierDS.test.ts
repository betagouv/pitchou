import { afterEach, expect, test, vi } from "vitest";
import downloadFichierDS from "./downloadFichierDS.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function startDownload(headers?: HeadersInit) {
  vi.useFakeTimers();
  const cancel = vi.fn();
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      stream = controller;
    },
    cancel,
  });
  vi.stubGlobal("fetch", async () => new Response(body, { headers }));
  const download = downloadFichierDS("https://example.invalid/file", 2);
  return { stream, cancel, download };
}

test.each(["1", "3"])(
  "cancels a mismatched Content-Length of %s before waiting for bytes",
  async (length) => {
    const { cancel, download } = startDownload({ "Content-Length": length });
    const result = download.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(0);
    const cancelledAtHeaders = cancel.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(cancelledAtHeaders).toBe(1);
    expect(await result).toMatchObject({
      message: "La taille du téléchargement diffère de celle du fichier.",
    });
  },
);

test("requests identity encoding and accepts a matching length", async () => {
  const fetch = vi.fn(
    async (_request: Request) =>
      new Response("OK", { headers: { "Content-Length": "2", "Content-Encoding": "identity" } }),
  );
  vi.stubGlobal("fetch", fetch);
  const { content } = await downloadFichierDS("https://example.invalid/file", 2);
  expect(fetch.mock.calls[0][0].headers.get("Accept-Encoding")).toBe("identity");
  expect(new TextDecoder().decode(content)).toBe("OK");
});

test("checks decoded bytes when the server still compresses the response", async () => {
  // Fetch exposes the decoded body but keeps the compressed response length.
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response("OK", { headers: { "Content-Length": "22", "Content-Encoding": "gzip" } }),
  );
  const { content } = await downloadFichierDS("https://example.invalid/file", 2);
  expect(new TextDecoder().decode(content)).toBe("OK");
  await expect(downloadFichierDS("https://example.invalid/file", 3)).rejects.toThrow(/taille/u);
});

test.each([false, true])(
  "cancels a stalled response after headers (first byte received: %s)",
  async (started) => {
    const { stream, cancel, download } = startDownload();
    const result = download.catch((error: unknown) => error);
    if (started) stream.enqueue(Uint8Array.of(1));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(cancel).toHaveBeenCalledOnce();
    expect(await result).toMatchObject({ name: "TimeoutError" });
  },
);

test("a slow download can take longer than the idle timeout while bytes keep arriving", async () => {
  const { stream, cancel, download } = startDownload();
  await vi.advanceTimersByTimeAsync(45_000);
  stream.enqueue(Uint8Array.of(1));
  await vi.advanceTimersByTimeAsync(45_000);
  stream.enqueue(Uint8Array.of(2));
  stream.close();
  const { content } = await download;
  expect(new Uint8Array(content)).toEqual(Uint8Array.of(1, 2));
  expect(cancel).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
