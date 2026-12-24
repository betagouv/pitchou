import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  changelogMediaUrl,
  cleanupChangelogMediaOrphans,
  deleteAllChangelogMedia,
} from "../changelogMedia.ts";
import { deleteObject, listObjectMetadata } from "../objectStorage.ts";

vi.mock(import("../objectStorage.ts"), () => ({
  deleteObject: vi.fn(),
  listObjectMetadata: vi.fn(),
}));
vi.mock(import("../database/fichier_upload.ts"), () => ({ headPendingUpload: vi.fn() }));

const FILE = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff.png";
const HOUR = 60 * 60 * 1_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

test("cleanup skips storage when the last save time is unknown", async () => {
  await cleanupChangelogMediaOrphans(7, "", new Date(NaN));
  expect(listObjectMetadata).not.toHaveBeenCalled();
});

test("a recent save protects an older image until Undo can restore it", async () => {
  const key = `changelog/7/${FILE}`;
  const removedAt = new Date();
  const image = `<img src="${changelogMediaUrl(7, FILE)}" />`;
  vi.mocked(listObjectMetadata).mockResolvedValue([{ key, lastModified: new Date(0) }]);

  vi.setSystemTime(removedAt.getTime() + HOUR - 1);
  await cleanupChangelogMediaOrphans(7, "", removedAt);
  expect(listObjectMetadata).not.toHaveBeenCalled();
  expect(deleteObject).not.toHaveBeenCalled();

  const restoredAt = new Date();
  vi.setSystemTime(restoredAt.getTime() + HOUR);
  await cleanupChangelogMediaOrphans(7, image, restoredAt);
  expect(listObjectMetadata).toHaveBeenCalledExactlyOnceWith(
    "changelog/7/",
    expect.any(AbortSignal),
  );
  expect(deleteObject).not.toHaveBeenCalled();
});

test("cleanup only removes unreferenced media at least one hour after both upload and save", async () => {
  const key = `changelog/7/${FILE}`;
  const other = "0e984725-c51c-4bf4-9960-e1c80e27aba0.mp4";
  const cutoff = Date.now() - HOUR;
  vi.mocked(listObjectMetadata).mockResolvedValueOnce([
    { key, lastModified: new Date(cutoff) },
    { key: `changelog/7/${other}`, lastModified: new Date(cutoff) },
    { key: key.replace(".png", ".jpg"), lastModified: new Date(cutoff + 1) },
    { key: key.replace(".png", ".gif") },
    { key: key.replace(".png", ".webp"), lastModified: new Date(NaN) },
  ]);
  const contenu = `<p>src="${changelogMediaUrl(7, FILE)}"</p><video src="${changelogMediaUrl(7, other)}"></video>`;
  await cleanupChangelogMediaOrphans(7, contenu, new Date(cutoff));
  const signal = vi.mocked(listObjectMetadata).mock.calls[0][1];
  expect(signal).toBeInstanceOf(AbortSignal);
  expect(deleteObject).toHaveBeenCalledExactlyOnceWith(key, signal);
});

test("cleanup stops if the deadline expires while listing media", async () => {
  const controller = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(controller.signal);
  vi.mocked(listObjectMetadata).mockImplementationOnce(async (_, signal) => {
    controller.abort(new DOMException("Deadline expired", "TimeoutError"));
    signal?.throwIfAborted();
    return [{ key: `changelog/7/${FILE}`, lastModified: new Date(0) }];
  });

  await cleanupChangelogMediaOrphans(7, "", new Date(0));
  expect(AbortSignal.timeout).toHaveBeenCalledExactlyOnceWith(10_000);
  expect(deleteObject).not.toHaveBeenCalled();
});

test("a slow deletion leaves the remaining media for a later editor visit", async () => {
  const controller = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(controller.signal);
  const key = `changelog/7/${FILE}`;
  vi.mocked(listObjectMetadata).mockResolvedValue([
    { key, lastModified: new Date(0) },
    { key: key.replace(".png", ".jpg"), lastModified: new Date(0) },
  ]);
  vi.mocked(deleteObject).mockImplementationOnce(async () => controller.abort());

  await cleanupChangelogMediaOrphans(7, "", new Date(0));
  expect(deleteObject).toHaveBeenCalledExactlyOnceWith(key, controller.signal);
});

test("an aborted storage request ends cleanup without failing the editor request", async () => {
  const controller = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(controller.signal);
  vi.mocked(listObjectMetadata).mockResolvedValue([
    { key: `changelog/7/${FILE}`, lastModified: new Date(0) },
  ]);
  vi.mocked(deleteObject).mockImplementationOnce(async () => {
    controller.abort();
    throw new DOMException("Request aborted", "AbortError");
  });
  await expect(cleanupChangelogMediaOrphans(7, "", new Date(0))).resolves.toBeUndefined();
  expect(deleteObject).toHaveBeenCalledTimes(1);
});

test("cleanup still reports storage failures unrelated to the deadline", async () => {
  vi.mocked(listObjectMetadata).mockRejectedValueOnce(new Error("Storage unavailable"));
  await expect(cleanupChangelogMediaOrphans(7, "", new Date(0))).rejects.toThrow(
    "Storage unavailable",
  );
});

test("deleting an entry gives all media requests one shared deadline", async () => {
  const controller = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(controller.signal);
  const key = `changelog/7/${FILE}`;
  vi.mocked(listObjectMetadata).mockResolvedValue([{ key }, { key: key.replace(".png", ".jpg") }]);
  vi.mocked(deleteObject).mockImplementationOnce(async () => controller.abort());

  await expect(deleteAllChangelogMedia(7)).rejects.toMatchObject({ name: "AbortError" });
  expect(AbortSignal.timeout).toHaveBeenCalledExactlyOnceWith(10_000);
  expect(listObjectMetadata).toHaveBeenCalledExactlyOnceWith("changelog/7/", controller.signal);
  expect(deleteObject).toHaveBeenCalledExactlyOnceWith(key, controller.signal);
});
