import type { FileId } from "@pitchou/types/database/public/File.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(import("../objectStorage.ts"), () => ({
  fileKey: (id: string) => `files/${id}`,
  putObject: vi.fn(),
  deleteObject: vi.fn(),
  getObject: vi.fn(),
}));

vi.mock(import("./file.ts"), () => ({
  addFile: vi.fn(),
  getFile: vi.fn(),
  deleteFile: vi.fn(),
}));

import * as objectStorage from "../objectStorage.ts";
import * as fileModule from "./file.ts";
import {
  loadFichierContent,
  storeNewFichier,
  deleteFichiersWithoutOtherReferences,
} from "./fichier.js";
import { fakeDatabase } from "./fakeDatabase.js";

const putObject = vi.mocked(objectStorage.putObject);
const deleteObject = vi.mocked(objectStorage.deleteObject);
const addFile = vi.mocked(fileModule.addFile);
const deleteFile = vi.mocked(fileModule.deleteFile);

beforeEach(() => {
  putObject.mockReset();
  deleteObject.mockReset();
  addFile.mockReset();
  deleteFile.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("storeNewFichier", () => {
  it("uploads to S3, then inserts file row, returning the file", async () => {
    putObject.mockResolvedValue();
    addFile.mockResolvedValue({ id: "file-1" as FileId, name: "f.pdf" });
    const db = fakeDatabase().build();
    const content = Buffer.from("DATA");

    const result = await storeNewFichier(
      {
        name: "f.pdf",
        content,
        media_type: "application/pdf",
        demarche_numerique_checksum: "abc",
        demarche_numerique_created_at: new Date(0),
      },
      db.knex,
    );

    expect(putObject).toHaveBeenCalledTimes(1);
    expect(addFile).toHaveBeenCalledTimes(1);
    expect(deleteObject).not.toHaveBeenCalled();
    expect(result).toEqual({ id: "file-1" as FileId, name: "f.pdf" });

    const [putKey, putBody, putContentType] = putObject.mock.calls[0];
    expect(putKey).toMatch(/^files\//u);
    expect(putBody).toBe(content);
    expect(putContentType).toBe("application/pdf");

    // The file row reuses the same UUID as the S3 key.
    const fileIdFromKey = putKey.slice("files/".length);
    expect(addFile.mock.calls[0][0]).toMatchObject({
      id: fileIdFromKey,
      name: "f.pdf",
      media_type: "application/pdf",
      size: String(content.byteLength),
    });

    // putObject happens before addFile.
    expect(putObject.mock.invocationCallOrder[0]).toBeLessThan(addFile.mock.invocationCallOrder[0]);
  });

  it("cleans up an unconfirmed S3 write and skips DB inserts", async () => {
    putObject.mockRejectedValue(new Error("S3 down"));
    addFile.mockResolvedValue({});
    const db = fakeDatabase().build();

    await expect(
      storeNewFichier({ name: "f.pdf", content: Buffer.from(""), media_type: null }, db.knex),
    ).rejects.toThrow(/S3 down/u);

    expect(addFile).not.toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
    expect(deleteObject).toHaveBeenCalledExactlyOnceWith(
      putObject.mock.calls[0][0],
      expect.any(AbortSignal),
    );
  });

  it.each(["write", "insert"])("preserves the %s error if cleanup also fails", async (stage) => {
    const failure = new Error(`file ${stage} failed`);
    if (stage === "write") putObject.mockRejectedValue(failure);
    else {
      putObject.mockResolvedValue();
      addFile.mockRejectedValue(failure);
    }
    deleteObject.mockRejectedValue(new Error("private storage details"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = fakeDatabase().build();

    await expect(
      storeNewFichier({ name: "f.pdf", content: Buffer.from(""), media_type: null }, db.knex),
    ).rejects.toBe(failure);

    expect(deleteObject).toHaveBeenCalledExactlyOnceWith(
      putObject.mock.calls[0][0],
      expect.any(AbortSignal),
    );
    expect(log).toHaveBeenCalledExactlyOnceWith(
      "Échec de la suppression d’un fichier dans le stockage.",
    );
  });
});

describe("loadFichierContent", () => {
  // The S3-stream and not-found branches are covered end-to-end
  // against a real DB + S3 in tests/integration/load-fichier-content.test.ts.
  // Only the "file not found" edge case is unit-tested here.
  it("returns null when file not found", async () => {
    const db = fakeDatabase().selectResolvesForTable("file", []).build();
    const result = await loadFichierContent("f-1" as FileId, db.knex);
    expect(result).toBeNull();
  });
});

describe("deleteFichiersWithoutOtherReferences", () => {
  it("returns [] without queries when the input list is empty", async () => {
    const db = fakeDatabase().build();
    const result = await deleteFichiersWithoutOtherReferences([], db.knex);
    expect(result).toEqual([]);
    expect(db.table).not.toHaveBeenCalled();
  });

  it("deletes file + S3 for files that are not referenced elsewhere", async () => {
    // No row references the file in any of the FK tables (default fakeDatabase returns []).
    const db = fakeDatabase().build();
    deleteFile.mockResolvedValue(1);
    deleteObject.mockResolvedValue();

    const result = await deleteFichiersWithoutOtherReferences(["file-1" as FileId], db.knex);

    expect(result).toEqual(["file-1" as FileId]);
    expect(deleteFile).toHaveBeenCalledWith("file-1", db.knex);
    expect(deleteObject).toHaveBeenCalledWith("files/file-1", expect.any(AbortSignal));
  });

  it("preserves files still referenced by another table", async () => {
    // The file shows up in avis_expert.saisine_fichier.
    const db = fakeDatabase()
      .selectResolvesForTable("avis_expert", [{ saisine_fichier: "file-1" }])
      .build();

    const result = await deleteFichiersWithoutOtherReferences(["file-1" as FileId], db.knex);

    expect(result).toEqual([]);
    expect(deleteFile).not.toHaveBeenCalled();
    expect(deleteObject).not.toHaveBeenCalled();
  });

  it("logs no file or storage details and gives each deletion its own timeout", async () => {
    const db = fakeDatabase().build();
    deleteFile.mockResolvedValue(1);
    deleteObject.mockRejectedValueOnce(new Error("private storage details")).mockResolvedValue();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const ids = ["file-1", "file-2"] as FileId[];

    await expect(deleteFichiersWithoutOtherReferences(ids, db.knex)).resolves.toEqual(ids);

    expect(log).toHaveBeenCalledExactlyOnceWith(
      "Échec de la suppression d’un fichier dans le stockage.",
    );
    expect(timeout.mock.calls).toEqual([[10_000], [10_000]]);
    expect(deleteObject.mock.calls.map(([key]) => key)).toEqual(["files/file-1", "files/file-2"]);
    expect(deleteObject.mock.calls[0][1]).toBe(timeout.mock.results[0].value);
    expect(deleteObject.mock.calls[1][1]).toBe(timeout.mock.results[1].value);
  });
});
