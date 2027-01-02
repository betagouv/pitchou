import { pendingKey } from "../pendingUpload.ts";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(import("node:crypto"), async (original) => ({
  ...(await original()),
  randomUUID: () => "aabbccdd-1234-4567-89ab-0123456789ab",
}));

vi.mock(import("../objectStorage.ts"), () => ({
  fileKey: (id: string) => `files/${id}`,
  headObject: vi.fn(),
  copyObject: vi.fn(),
  deleteObject: vi.fn(),
  getObject: vi.fn(),
}));

vi.mock(import("./file.ts"), () => ({
  addFile: vi.fn(),
}));

import * as objectStorage from "../objectStorage.ts";
import * as fileModule from "./file.ts";
import {
  loadPendingUploadContent,
  registerUploadedFichier,
  UploadedFichierError,
} from "./fichier_upload.ts";
import { fakeDatabase } from "./fakeDatabase.js";
import type { FileId } from "@pitchou/types/database/public/File.ts";

const headObject = vi.mocked(objectStorage.headObject);
const copyObject = vi.mocked(objectStorage.copyObject);
const deleteObject = vi.mocked(objectStorage.deleteObject);
const addFile = vi.mocked(fileModule.addFile);

const id = "aabbccdd-1234-4567-89ab-0123456789ab" as FileId;
const scope = { app: "admin", userId: 1 } as const;
const upload = { scope, id: "0f4b1e3c-7d2a-4c5e-9b1f-2a3c4d5e6f70" as FileId, name: "arrete.pdf" };
const pending = pendingKey(upload.id, scope);

beforeEach(() => {
  headObject.mockReset();
  copyObject.mockReset().mockResolvedValue();
  deleteObject.mockReset().mockResolvedValue();
  addFile.mockReset();
  vi.mocked(objectStorage.getObject).mockReset();
  delete process.env.MAX_UPLOAD_SIZE;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("registerUploadedFichier", () => {
  it("copies the pending object under files/, inserts the row, then drops the pending object", async () => {
    headObject.mockResolvedValue({ contentLength: 12, contentType: "application/pdf" });
    addFile.mockResolvedValue({ id, name: "arrete.pdf" });
    const db = fakeDatabase().build();

    const timeout = vi.spyOn(AbortSignal, "timeout");
    const result = await registerUploadedFichier(upload, db.knex);

    expect(timeout.mock.calls).toEqual([[10_000], [180_000], [10_000]]);
    const [head, copy, cleanup] = timeout.mock.results;
    expect(headObject).toHaveBeenCalledWith(pending, head.value);
    expect(copyObject).toHaveBeenCalledExactlyOnceWith(pending, `files/${id}`, copy.value);
    expect(addFile).toHaveBeenCalledWith(
      { id, name: "arrete.pdf", media_type: "application/pdf", size: "12" },
      db.knex,
    );
    expect(deleteObject).toHaveBeenCalledWith(pending, cleanup.value);
    expect(result).toEqual({ id, name: "arrete.pdf" });
    expect(addFile).toHaveBeenCalledBefore(deleteObject);
  });

  it("stores a null media type when storage only has its default content type", async () => {
    headObject.mockResolvedValue({ contentLength: 3, contentType: "binary/octet-stream" });
    addFile.mockResolvedValue({ id });

    await registerUploadedFichier(upload, fakeDatabase().build().knex);

    expect(addFile).toHaveBeenCalledWith(
      expect.objectContaining({ media_type: null }),
      expect.anything(),
    );
  });

  it("rejects an id that is not a UUID without touching storage", async () => {
    await expect(
      registerUploadedFichier(
        { scope, id: "../files/x" as FileId, name: "x" },
        fakeDatabase().build().knex,
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(headObject).not.toHaveBeenCalled();
  });

  it("fails with not_found when the browser never sent the object", async () => {
    headObject.mockResolvedValue(null);

    await expect(
      registerUploadedFichier(upload, fakeDatabase().build().knex),
    ).rejects.toBeInstanceOf(UploadedFichierError);
    expect(copyObject).not.toHaveBeenCalled();
    expect(addFile).not.toHaveBeenCalled();
  });

  it("refuses and discards an object above the size limit", async () => {
    process.env.MAX_UPLOAD_SIZE = "10";
    headObject.mockResolvedValue({ contentLength: 11 });

    await expect(
      registerUploadedFichier(upload, fakeDatabase().build().knex),
    ).rejects.toMatchObject({
      status: 413,
    });
    expect(deleteObject).toHaveBeenCalledWith(pending, expect.any(AbortSignal));
    expect(copyObject).not.toHaveBeenCalled();
  });

  it("deletes the copied object when the row insert fails, and keeps the pending one", async () => {
    headObject.mockResolvedValue({ contentLength: 1 });
    addFile.mockRejectedValue(new Error("db down"));

    await expect(registerUploadedFichier(upload, fakeDatabase().build().knex)).rejects.toThrow(
      "db down",
    );
    expect(deleteObject).toHaveBeenCalledExactlyOnceWith(`files/${id}`, expect.any(AbortSignal));
  });

  it("still succeeds when dropping the pending object fails", async () => {
    headObject.mockResolvedValue({ contentLength: 1 });
    addFile.mockResolvedValue({ id });
    deleteObject.mockRejectedValue(new Error("S3 unavailable"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(registerUploadedFichier(upload, fakeDatabase().build().knex)).resolves.toEqual({
      id,
    });
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      "Échec de la suppression du fichier en attente.",
    );
  });
});

describe("loadPendingUploadContent", () => {
  it("reads the pending bytes with a separate deadline after checking metadata", async () => {
    headObject.mockResolvedValue({ contentLength: 6 });
    vi.mocked(objectStorage.getObject).mockResolvedValue({
      body: Readable.from([Buffer.from("abc"), new Uint8Array([100, 101, 102])]),
    });

    const timeout = vi.spyOn(AbortSignal, "timeout");
    expect((await loadPendingUploadContent(upload, 6)).toString()).toBe("abcdef");
    expect(timeout.mock.calls).toEqual([[10_000], [180_000]]);
    expect(headObject).toHaveBeenCalledWith(pending, timeout.mock.results[0].value);
    expect(objectStorage.getObject).toHaveBeenCalledWith(pending, timeout.mock.results[1].value);
  });

  it("fails before reading when the object was never sent", async () => {
    headObject.mockResolvedValue(null);

    await expect(loadPendingUploadContent(upload)).rejects.toBeInstanceOf(UploadedFichierError);
    expect(objectStorage.getObject).not.toHaveBeenCalled();
  });

  it("rejects oversized pending objects before downloading", async () => {
    headObject.mockResolvedValue({ contentLength: 7 });
    await expect(loadPendingUploadContent(upload, 6)).rejects.toMatchObject({ status: 413 });
    expect(objectStorage.getObject).not.toHaveBeenCalled();
  });

  it("stops reading as soon as the pending stream exceeds the limit", async () => {
    headObject.mockResolvedValue({ contentLength: 6 });
    const body = Readable.from([Buffer.alloc(4), Buffer.alloc(3)]);
    vi.mocked(objectStorage.getObject).mockResolvedValue({ body });
    await expect(loadPendingUploadContent(upload, 6)).rejects.toMatchObject({ status: 413 });
    expect(body.destroyed).toBe(true);
  });

  it("closes a larger replacement without reading its body", async () => {
    headObject.mockResolvedValue({ contentLength: 6 });
    const body = Readable.from([Buffer.alloc(7)]);
    vi.mocked(objectStorage.getObject).mockResolvedValue({ body, contentLength: 7 });
    await expect(loadPendingUploadContent(upload, 6)).rejects.toMatchObject({ status: 413 });
    expect(body.readableDidRead).toBe(false);
    expect(body.destroyed).toBe(true);
  });

  it("aborts a stalled stream after receiving the headers", async () => {
    const controller = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    headObject.mockResolvedValue({ contentLength: 6 });
    const body = new Readable({ read: () => controller.abort() });
    vi.mocked(objectStorage.getObject).mockResolvedValue({ body });
    await expect(loadPendingUploadContent(upload, 6)).rejects.toMatchObject({ name: "AbortError" });
    expect(body.destroyed).toBe(true);
  });
});
