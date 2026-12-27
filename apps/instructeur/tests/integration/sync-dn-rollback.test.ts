import { randomUUID } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import type { Knex } from "knex";
import * as storage from "@pitchou/server/objectStorage.ts";
import { runSynchronization } from "../../../../libs/worker/sync-demarche-numerique/run.ts";
import downloadNewFichiers from "../../../../libs/worker/synchronization-ds/downloadNewFichiers.ts";
import { db } from "../setup/db.ts";
import { getTestS3 } from "../setup/s3.ts";
import { createFichierS3 } from "../factories/fichier.ts";
import { s3HasKey } from "../helpers/fileStorage.ts";

const mocks = vi.hoisted(() => ({ synchronize: vi.fn(), record: vi.fn() }));
vi.mock("@pitchou/server/database.ts", async () => ({
  directDatabaseConnection: (await import("../setup/db.ts")).db,
  addDemarcheNumerique88444SynchronizationResult: mocks.record,
  closeDatabaseConnection: vi.fn(),
}));
vi.mock("@pitchou/server/dossierNotificationEmails.ts", () => ({
  dispatchArrivalEmailsAfterCommit: vi.fn(),
}));
vi.mock("../../../../libs/worker/synchronization-ds/synchronizeDemarcheNumerique.ts", () => ({
  synchronizeDemarcheNumerique: mocks.synchronize,
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

async function run(fail: boolean) {
  vi.stubEnv("DATABASE_URL", "postgresql://unused");
  vi.stubEnv("DEMARCHE_SIMPLIFIEE_API_TOKEN", "test");
  const cached = await createFichierS3(db, await getTestS3());
  const file = {
    filename: cached.name,
    contentType: "application/pdf",
    checksum: randomUUID(),
    byteSize: String(cached.bytes.length),
    byteSizeBigInt: String(cached.bytes.length),
    createdAt: "2026-01-01",
    url: "https://example.invalid/file",
  };
  await db("file").where({ id: cached.id }).update({ demarche_numerique_checksum: file.checksum });
  vi.stubGlobal("fetch", async () => new Response(new Uint8Array(cached.bytes)));
  const files = [file, { ...file, checksum: randomUUID() }, { ...file, checksum: randomUUID() }];
  let ids: string[] = [];
  mocks.synchronize.mockImplementationOnce(
    async ({ transaction }: { transaction: Knex.Transaction }) => {
      const result = await downloadNewFichiers(new Map([[101, files]]), transaction, "attachment");
      ids = result.get(101) ?? [];
      if (fail) throw new Error("Import failed after storing files");
    },
  );
  const code = await runSynchronization(["--IdSchemaDS", "derogation-especes-protegees"]);
  expect(ids).toHaveLength(3);
  expect(ids[0]).toBe(cached.id);
  expect(await s3HasKey(cached.key)).toBe(true);
  return { code, created: ids.slice(1) };
}

test("a failed import removes only newly stored DN objects after rollback", async () => {
  const { code, created } = await run(true);
  expect(code).toBe(1);
  expect(await db("file").whereIn("id", created)).toHaveLength(0);
  for (const id of created) expect(await s3HasKey(storage.fileKey(id))).toBe(false);
});

test("a failure to record success after commit preserves imported files", async () => {
  mocks.record.mockRejectedValueOnce(new Error("Status unavailable"));
  const { code, created } = await run(false);
  expect(code).toBe(1);
  expect(await db("file").whereIn("id", created)).toHaveLength(2);
  for (const id of created) expect(await s3HasKey(storage.fileKey(id))).toBe(true);
});

test("one failed deletion does not prevent cleanup of the other files or expose S3 details", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(storage, "deleteObject").mockRejectedValueOnce(new Error("private S3 detail"));
  const { code, created } = await run(true);
  expect(code).toBe(1);
  expect(await s3HasKey(storage.fileKey(created[0]))).toBe(true);
  expect(await s3HasKey(storage.fileKey(created[1]))).toBe(false);
  expect(log.mock.calls).toEqual([
    ["Échec du nettoyage d’un fichier après annulation de la synchronisation."],
    ["Échec de la synchronisation · Synchronisation des dossiers"],
  ]);
});
