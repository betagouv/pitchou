import { afterEach, expect, test, vi } from "vitest";
import { sendFilesToStorage } from "./storageUpload.ts";
import type { UploadUrl } from "@pitchou/types/API_Pitchou.ts";

afterEach(() => vi.unstubAllGlobals());

function mockStorage() {
  const requests: FakeRequest[] = [];
  class FakeRequest {
    status = 200;
    listeners = new Map<string, () => void>();
    progress: (event: { lengthComputable: boolean; loaded: number }) => void = () => {};
    upload = {
      addEventListener: (_name: string, listener: typeof this.progress) => {
        this.progress = listener;
      },
    };
    open = vi.fn();
    send = vi.fn();
    addEventListener(name: string, listener: () => void) {
      this.listeners.set(name, listener);
    }
    constructor() {
      requests.push(this);
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeRequest);
  return requests;
}

const files = [new File(["abcd"], "first.txt"), new File(["ef"], "second.txt")];
const first = { id: "first" as UploadUrl["id"], url: "https://storage.test/first" };
const second = { id: "second" as UploadUrl["id"], url: "https://storage.test/second" };

test("waits for the previous upload before signing the next file and reports total progress", async () => {
  const requests = mockStorage();
  const sign = vi.fn().mockResolvedValueOnce([first]).mockResolvedValueOnce([second]);
  const progress = vi.fn();
  const result = sendFilesToStorage(files, sign, progress);
  await vi.waitFor(() => expect(requests).toHaveLength(1));
  expect(progress).toHaveBeenLastCalledWith(0);
  expect(requests[0].open).toHaveBeenCalledWith("PUT", first.url);
  expect(requests[0].send).toHaveBeenCalledWith(files[0]);
  requests[0].progress({ lengthComputable: true, loaded: 2 });
  expect(progress).toHaveBeenLastCalledWith(2 / 6);
  expect(sign.mock.calls).toEqual([[4]]);
  requests[0].listeners.get("load")!();
  await vi.waitFor(() => expect(requests).toHaveLength(2));
  expect(sign.mock.calls).toEqual([[4], [2]]);
  expect(progress).toHaveBeenLastCalledWith(4 / 6);
  expect(requests[1].open).toHaveBeenCalledWith("PUT", second.url);
  expect(requests[1].send).toHaveBeenCalledWith(files[1]);
  requests[1].progress({ lengthComputable: true, loaded: 1 });
  expect(progress).toHaveBeenLastCalledWith(5 / 6);
  requests[1].listeners.get("load")!();
  await expect(result).resolves.toEqual([
    { id: "first", name: "first.txt" },
    { id: "second", name: "second.txt" },
  ]);
  expect(progress).toHaveBeenLastCalledWith(1);
});

test("rejects an empty file before starting any transfer", async () => {
  const sign = vi.fn();
  const selection = [files[0], new File([], "empty.txt")];
  await expect(sendFilesToStorage(selection, sign, vi.fn())).rejects.toThrow("empty.txt est vide");
  expect(sign).not.toHaveBeenCalled();
});

test("requires exactly one signed URL before uploading", async () => {
  const requests = mockStorage();
  for (const urls of [[], [first, second]]) {
    const sign = vi.fn().mockResolvedValue(urls);
    await expect(sendFilesToStorage(files, sign, vi.fn())).rejects.toThrow("une URL par fichier");
  }
  expect(requests).toHaveLength(0);
});

test("does not sign later files if storage rejects an upload", async () => {
  const requests = mockStorage();
  const sign = vi.fn().mockResolvedValue([first]);
  const result = sendFilesToStorage(files, sign, vi.fn());
  await vi.waitFor(() => expect(requests).toHaveLength(1));
  requests[0].status = 403;
  requests[0].listeners.get("load")!();
  await expect(result).rejects.toThrow("first.txt a échoué (403)");
  expect(sign).toHaveBeenCalledTimes(1);
});
