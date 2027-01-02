import { pendingKey } from "./pendingUpload.ts";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import {
  changelogMediaResponse,
  changelogMediaUrl,
  isOwnMediaUrl,
  isValidMediaFileName,
  referencedMediaFileNames,
  registerChangelogMediaUpload,
} from "./changelogMedia.ts";
import { headPendingUpload } from "./database/fichier_upload.ts";
import { copyObject, deleteObject, getObject } from "./objectStorage.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";

beforeEach(() => {
  vi.mocked(copyObject).mockReset().mockResolvedValue(undefined);
  vi.mocked(deleteObject).mockReset().mockResolvedValue(undefined);
  vi.mocked(getObject).mockReset();
  vi.mocked(headPendingUpload).mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const FILE = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff.png";

test("isValidMediaFileName accepts <uuid>.<extension> only", () => {
  expect(isValidMediaFileName(FILE)).toBe(true);
  expect(isValidMediaFileName("6f9619ff-8b86-4d01-b42d-00cf4fc964ff.webm")).toBe(true);
  expect(isValidMediaFileName("capture.png")).toBe(false);
  expect(isValidMediaFileName("../files/x")).toBe(false);
  expect(isValidMediaFileName("6f9619ff-8b86-4d01-b42d-00cf4fc964ff")).toBe(false);
  expect(isValidMediaFileName("6f9619ff-8b86-4d01-b42d-00cf4fc964ff.svg")).toBe(false);
  expect(isValidMediaFileName(`${FILE}/other`)).toBe(false);
});

test("isOwnMediaUrl only matches the entry's own serving URLs", () => {
  expect(isOwnMediaUrl(changelogMediaUrl(7, FILE), 7)).toBe(true);
  expect(isOwnMediaUrl(changelogMediaUrl(7, FILE), 8)).toBe(false);
  expect(isOwnMediaUrl(changelogMediaUrl(77, FILE), 7)).toBe(false);
  expect(isOwnMediaUrl(`https://evil.example${changelogMediaUrl(7, FILE)}`, 7)).toBe(false);
  expect(isOwnMediaUrl("/changelog-media/7/../8/x.png", 7)).toBe(false);
});

test("referencedMediaFileNames collects the entry's media from src attributes", () => {
  const other = "0e984725-c51c-4bf4-9960-e1c80e27aba0.mp4";
  const contenu =
    `<p>a</p><img src="${changelogMediaUrl(7, FILE)}" alt="capture" />` +
    `<video src="${changelogMediaUrl(7, other)}" controls></video>` +
    `<img src="${changelogMediaUrl(9, FILE)}" />` +
    '<img src="https://evil.example/pixel.png" />';
  expect(referencedMediaFileNames(7, contenu)).toEqual(new Set([FILE, other]));
  expect(referencedMediaFileNames(8, contenu)).toEqual(new Set());
});

test("text resembling an unfinished src does not hide the next embedded image", () => {
  const contenu = `<p>src="</p><img src="${changelogMediaUrl(7, FILE)}" />`;
  expect(referencedMediaFileNames(7, contenu)).toEqual(new Set([FILE]));
});

test("only an image or video src counts as a media reference", () => {
  const url = changelogMediaUrl(7, FILE);
  const contenu =
    `<p>src="${url}"</p><a href="${url}">Lien</a>` +
    `<img alt='src="${url}"' data-src="${url}" />` +
    `<video src="${url}?preview=1"></video>`;
  expect(referencedMediaFileNames(7, contenu)).toEqual(new Set());
});

vi.mock(import("./objectStorage.ts"), () => ({
  copyObject: vi.fn(),
  deleteObject: vi.fn(),
  getObject: vi.fn(),
}));
vi.mock(import("./database/fichier_upload.ts"), () => ({ headPendingUpload: vi.fn() }));

const UPLOAD_ID = "0f4b1e3c-7d2a-4c5e-9b1f-2a3c4d5e6f70" as FileId;
const scope = { app: "admin", userId: 1 } as const;
const PENDING_KEY = pendingKey(UPLOAD_ID, scope);

function mockStorage(contentType: string, bytes: Buffer) {
  const objects = new Map([[PENDING_KEY, bytes]]);
  vi.mocked(headPendingUpload).mockResolvedValue({ contentLength: bytes.length, contentType });
  vi.mocked(copyObject).mockImplementation(async (source, destination) => {
    const value = objects.get(source);
    if (!value) throw new Error(`Missing object ${source}`);
    objects.set(destination, Buffer.from(value));
    if (source === PENDING_KEY) objects.set(source, Buffer.from("Replacement pending upload"));
  });
  vi.mocked(getObject).mockImplementation(async (key) => {
    const value = objects.get(key);
    if (!value) throw new Error(`Missing object ${key}`);
    return {
      body: Readable.from([value.subarray(0, 3), value.subarray(3)]),
      contentLength: value.length,
      contentType,
    };
  });
  return objects;
}

test.each([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/gif", "gif"],
  ["image/webp", "webp"],
  ["video/mp4", "mp4"],
  ["video/webm", "webm"],
])("registers %s from the validated copy", async (contentType, extension) => {
  const name = `sample.${extension}`;
  const bytes = await readFile(new URL(`./changelogMedia/fixtures/${name}`, import.meta.url));
  const objects = mockStorage(contentType, bytes);
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const url = await registerChangelogMediaUpload(7, { scope, id: UPLOAD_ID, name });

  const fileName = url.slice("/changelog-media/7/".length);
  expect(isValidMediaFileName(fileName)).toBe(true);
  expect(fileName.endsWith(`.${extension}`)).toBe(true);
  const stagedKey = vi.mocked(copyObject).mock.calls[0][1];
  expect(stagedKey).toMatch(/^pending\/changelog-validation\//u);
  expect(headPendingUpload).toHaveBeenCalledExactlyOnceWith({ scope, id: UPLOAD_ID, name });
  expect(timeout.mock.calls).toEqual([[180_000], [10_000]]);
  const signal = timeout.mock.results[0].value;
  expect(copyObject).toHaveBeenNthCalledWith(1, PENDING_KEY, stagedKey, signal);
  expect(getObject).toHaveBeenCalledExactlyOnceWith(stagedKey, signal);
  expect(copyObject).toHaveBeenNthCalledWith(2, stagedKey, `changelog/7/${fileName}`, signal);
  expect(objects.get(`changelog/7/${fileName}`)).toEqual(bytes);
  expect(deleteObject).toHaveBeenCalledWith(PENDING_KEY, expect.any(AbortSignal));
  expect(deleteObject).toHaveBeenCalledWith(stagedKey, expect.any(AbortSignal));
});

test("registerChangelogMediaUpload refuses a type the changelog does not serve", async () => {
  const upload = { scope, id: UPLOAD_ID, name: "doc.pdf" };
  mockStorage("application/pdf", Buffer.alloc(3));

  await expect(registerChangelogMediaUpload(7, upload)).rejects.toMatchObject({ status: 400 });
  expect(copyObject).not.toHaveBeenCalled();
});

test.each(["image/png", "video/mp4", "video/webm"])(
  "rejects plain text declared as %s and removes the private copy",
  async (contentType) => {
    mockStorage(contentType, Buffer.from("Plain text"));
    await expect(
      registerChangelogMediaUpload(7, { scope, id: UPLOAD_ID, name: "sample" }),
    ).rejects.toMatchObject({ status: 400 });

    expect(copyObject).toHaveBeenCalledTimes(1);
    const stagedKey = vi.mocked(copyObject).mock.calls[0][1];
    expect(deleteObject).toHaveBeenCalledExactlyOnceWith(stagedKey, expect.any(AbortSignal));
  },
);

test("enforces the size limit on the private copy", async () => {
  vi.stubEnv("MAX_UPLOAD_SIZE", "10");
  mockStorage("image/png", Buffer.alloc(11));
  vi.mocked(headPendingUpload).mockResolvedValue({ contentLength: 9, contentType: "image/png" });

  await expect(
    registerChangelogMediaUpload(7, { scope, id: UPLOAD_ID, name: "large.png" }),
  ).rejects.toMatchObject({ status: 413 });
  expect(copyObject).toHaveBeenCalledTimes(1);
});

test("a stalled header read closes the stream and only cleans up the staged copy", async () => {
  const controller = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(controller.signal);
  mockStorage("image/png", Buffer.alloc(40));
  const body = new Readable({ read: () => controller.abort() });
  vi.mocked(getObject).mockResolvedValueOnce({ body, contentLength: 40, contentType: "image/png" });
  const request = registerChangelogMediaUpload(7, { scope, id: UPLOAD_ID, name: "sample.png" });
  await expect(request).rejects.toMatchObject({ name: "AbortError" });
  expect(body.destroyed).toBe(true);
  expect(copyObject).toHaveBeenCalledTimes(1);
  const stagedKey = vi.mocked(copyObject).mock.calls[0][1];
  const cleanup = expect.objectContaining({ aborted: false });
  expect(deleteObject).toHaveBeenCalledExactlyOnceWith(stagedKey, cleanup);
});

test("media response uses the approved filename type", async () => {
  const bytes = Buffer.from("stored bytes");
  vi.mocked(getObject).mockResolvedValue({
    body: Readable.from([bytes]),
    contentLength: bytes.length,
    contentType: "application/octet-stream",
  });

  const response = await changelogMediaResponse(7, FILE);
  expect(response?.headers.get("content-type")).toBe("image/png");
  expect(response?.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response?.headers.get("content-length")).toBe(String(bytes.length));
  expect(await response?.text()).toBe("stored bytes");
});
