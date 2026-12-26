import { afterEach, expect, test, vi } from "vitest";
import downloadFichierDS from "./downloadFichierDS.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function startDownload() {
  vi.useFakeTimers();
  const cancel = vi.fn();
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      stream = controller;
    },
    cancel,
  });
  vi.stubGlobal("fetch", async () => new Response(body));
  const download = downloadFichierDS("https://example.invalid/file", 2);
  return { stream, cancel, download };
}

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
