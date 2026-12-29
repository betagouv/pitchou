import type { Knex } from "knex";
import { afterEach, expect, test, vi } from "vitest";
import {
  registerUploadedFichier,
  withUploadTransaction,
} from "@pitchou/server/database/fichier_upload.ts";
import * as storage from "@pitchou/server/objectStorage.ts";
import { putPendingUpload, readS3Body } from "../helpers/fileStorage.ts";
import { db } from "../setup/db.ts";

vi.mock("@pitchou/server/database.ts", () => ({
  directDatabaseConnection: {
    async transaction(save: (trx: Knex.Transaction) => Promise<unknown>) {
      await db.transaction(save);
      throw new Error("Lost COMMIT response");
    },
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
});

test("keeps the saved object when the COMMIT response is lost", async () => {
  const upload = await putPendingUpload("saved", "saved.pdf");
  await expect(
    withUploadTransaction((trx) => registerUploadedFichier(upload, trx)),
  ).rejects.toThrow("Lost COMMIT response");
  const file = await db("file").first();
  expect(await readS3Body(storage.fileKey(file.id))).toBe("saved");
});

test("a stalled deletion lets other copies proceed and preserves the save error", async () => {
  const first = await putPendingUpload("first", "first.pdf");
  const second = await putPendingUpload("second", "second.pdf");
  const error = new Error("Save failed");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const stalled = Promise.withResolvers<void>();
  const deletion = vi.spyOn(storage, "deleteObject");
  const save = withUploadTransaction(async (trx) => {
    await registerUploadedFichier(first, trx);
    await registerUploadedFichier(second, trx);
    deletion.mockImplementationOnce(async () => {
      await stalled.promise;
      throw new Error("private storage details");
    });
    throw error;
  });
  const failure = save.catch((caught: unknown) => caught);
  try {
    await expect
      .poll(() => deletion.mock.calls.filter(([key]) => key.startsWith("files/")))
      .toHaveLength(2);
  } finally {
    stalled.resolve();
    expect(await failure).toBe(error);
  }
  expect(await db("file")).toHaveLength(0);
  expect(await storage.listObjectMetadata("files/")).toHaveLength(1);
  expect(log).toHaveBeenCalledExactlyOnceWith("Échec du nettoyage de la copie d’un fichier.");
});
