import { randomUUID } from "node:crypto";
import { afterEach, assert, expect, test, vi } from "vitest";
import type { Knex } from "knex";
import {
  addDemarcheNumerique88444SynchronizationResult,
  getLastSuccessfulDemarcheNumerique88444SynchronizationTimestamp,
} from "@pitchou/server/database/helpers.ts";
import * as storage from "@pitchou/server/objectStorage.ts";
import { runSynchronization } from "../../../../libs/worker/sync-demarche-numerique/run.ts";
import downloadNewFichiers from "../../../../libs/worker/synchronization-ds/downloadNewFichiers.ts";
import { prepareDossierFiles } from "../../../../libs/worker/synchronization-ds/synchronizeDossierFiles.ts";
import { db } from "../setup/db.ts";
import { getTestS3 } from "../setup/s3.ts";
import { createFichierS3 } from "../factories/fichier.ts";
import { s3HasKey } from "../helpers/fileStorage.ts";

const mocks = vi.hoisted(() => ({ synchronize: vi.fn(), record: vi.fn(), dispatch: vi.fn() }));
vi.mock("@pitchou/server/database.ts", async () => ({
  directDatabaseConnection: (await import("../setup/db.ts")).db,
  addDemarcheNumerique88444SynchronizationResult: mocks.record,
  closeDatabaseConnection: vi.fn(),
}));
vi.mock("@pitchou/server/dossierNotificationEmails.ts", () => ({
  dispatchArrivalEmailsAfterCommit: mocks.dispatch,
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

const scheduled = ["--IdSchemaDS", "derogation-especes-protegees"];
const incomplete = "Synchronisation incomplète · certains fichiers n’ont pas pu être importés.";

function configureWorker() {
  vi.stubEnv("DATABASE_URL", "postgresql://unused");
  vi.stubEnv("DEMARCHE_SIMPLIFIEE_API_TOKEN", "test");
}

async function run(fail: boolean) {
  configureWorker();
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
  const code = await runSynchronization(scheduled);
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

test.each(["download", "storage"])(
  "a %s failure preserves other files and the previous success timestamp",
  async (failure) => {
    configureWorker();
    const previous = new Date("2026-01-01T00:00:00Z");
    mocks.record.mockImplementation((result) =>
      addDemarcheNumerique88444SynchronizationResult(result, db),
    );
    await addDemarcheNumerique88444SynchronizationResult(
      { success: true, timestamp: previous, error: null },
      db,
    );
    const file = {
      filename: "private.pdf",
      contentType: "application/pdf",
      checksum: randomUUID(),
      byteSize: "3",
      byteSizeBigInt: "3",
      createdAt: "2026-01-01",
      url: "https://example.invalid/private",
    };
    const second = { ...file, checksum: randomUUID(), url: "https://example.invalid/second" };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      async (request: Request) =>
        new Response(request.url === file.url && failure === "download" ? "ab" : "abc"),
    );
    if (failure === "storage")
      vi.spyOn(storage, "putObject").mockRejectedValueOnce(new Error("private storage details"));
    mocks.synchronize.mockImplementationOnce(async ({ transaction }) => {
      await downloadNewFichiers(new Map([[101, [file, second]]]), transaction, "attachment");
    });
    let committedId: string | undefined;
    mocks.dispatch.mockImplementationOnce(async () => {
      committedId = (
        await db("file").where({ demarche_numerique_checksum: second.checksum }).first()
      )?.id;
    });
    const started = Date.now();
    expect(await runSynchronization(scheduled)).toBe(1);
    const state = await db("demarche_numerique_synchronization_state")
      .where({ demarche_number: 88444 })
      .first();
    expect(state.scheduled_checkpoint.getTime()).toBeGreaterThanOrEqual(started);
    assert.isDefined(committedId);
    expect(await s3HasKey(storage.fileKey(committedId))).toBe(true);
    expect(await getLastSuccessfulDemarcheNumerique88444SynchronizationTimestamp(db)).toEqual(
      previous,
    );
    expect(mocks.record).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ success: false, error: incomplete }),
    );
    expect(log).toHaveBeenCalledWith(incomplete);
    expect(JSON.stringify(log.mock.calls)).not.toContain("private");

    // The next run can use a fallback URL for the same document.
    mocks.synchronize.mockImplementationOnce(async ({ transaction, pending }) => {
      expect(pending.delete(101)).toBe(true);
      await downloadNewFichiers(
        new Map([[101, [file, { ...file, url: second.url }]]]),
        transaction,
        "attachment",
      );
    });
    expect(await runSynchronization(scheduled)).toBe(0);
    expect(mocks.record).toHaveBeenLastCalledWith(
      expect.objectContaining({ success: true, error: null }),
    );
  },
);

test("a manual import distinguishes unavailable species files from invalid spreadsheets", async () => {
  configureWorker();
  const file = await createFichierS3(db, await getTestS3(), {
    name: "file.ods",
    mediaType: "application/vnd.oasis.opendocument.spreadsheet",
    bytes: Buffer.from("invalid spreadsheet"),
  });
  vi.spyOn(storage, "getObject").mockRejectedValueOnce(new Error("private storage details"));
  mocks.synchronize.mockImplementation(async ({ transaction, pending }) => {
    pending.delete(101);
    await prepareDossierFiles(
      { especesImpactees: new Map([[101, file.id]]), piecesJointesPetitionnaire: new Map() },
      transaction,
    );
  });
  const manual = [...scheduled, "--lastModified", "2026-01-01"];
  expect(await runSynchronization(manual)).toBe(1);
  expect(mocks.record).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ success: false, error: incomplete }),
  );
  expect(mocks.dispatch).toHaveBeenCalledOnce();
  expect(await runSynchronization(manual)).toBe(0);
  expect(mocks.record).toHaveBeenLastCalledWith(
    expect.objectContaining({ success: true, error: null }),
  );
});
