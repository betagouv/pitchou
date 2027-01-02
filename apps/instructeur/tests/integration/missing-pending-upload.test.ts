import { pendingKey, type ScopedUpload } from "@pitchou/server/pendingUpload.ts";
import { afterEach, expect, test, vi } from "vitest";
import { registerChangelogMediaUpload } from "@pitchou/server/changelogMedia.ts";
import {
  loadPendingUploadContent,
  registerUploadedFichier,
  UploadedFichierError,
} from "@pitchou/server/database/fichier_upload.ts";
import * as storage from "@pitchou/server/objectStorage.ts";
import { putPendingUpload, readS3Body } from "../helpers/fileStorage.ts";
import { db } from "../setup/db.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

test.each([
  ["especes.ods", "application/vnd.oasis.opendocument.spreadsheet", loadPendingUploadContent],
  ["avis.pdf", "application/pdf", (upload: ScopedUpload) => registerUploadedFichier(upload, db)],
  ["image.png", "image/png", (upload: ScopedUpload) => registerChangelogMediaUpload(1, upload)],
] as const)(
  "reports a pending upload lost after checking %s",
  async (name, mediaType, transfer) => {
    const upload = await putPendingUpload("test bytes", name, mediaType);
    const head = storage.headObject;
    vi.spyOn(storage, "headObject").mockImplementationOnce(async (key, signal) => {
      const metadata = await head(key, signal);
      expect(metadata).not.toBeNull();
      await storage.deleteObject(key);
      return metadata;
    });

    const result = transfer(upload);
    await expect(result).rejects.toBeInstanceOf(UploadedFichierError);
    await expect(result).rejects.toMatchObject({
      status: 400,
      message: `Le fichier ${name} n'est plus disponible. Veuillez le renvoyer.`,
    });
    expect(await db("file")).toHaveLength(0);
  },
);

test("a denied read preserves the storage error and the pending upload", async () => {
  const upload = await putPendingUpload("test bytes", "especes.ods");
  const failure = Object.assign(new Error("Access denied"), { name: "AccessDenied" });
  vi.spyOn(storage, "getObject").mockRejectedValueOnce(failure);
  await expect(loadPendingUploadContent(upload)).rejects.toBe(failure);
  expect(await readS3Body(pendingKey(upload.id, upload.scope))).toBe("test bytes");
});
