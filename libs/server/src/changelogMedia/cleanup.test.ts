import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { changelogMediaUrl, cleanupChangelogMediaOrphans } from "../changelogMedia.ts";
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
  expect(listObjectMetadata).toHaveBeenCalledExactlyOnceWith("changelog/7/");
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
  expect(deleteObject).toHaveBeenCalledExactlyOnceWith(key);
});
