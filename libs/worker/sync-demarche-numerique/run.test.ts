import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as storage from "@pitchou/server/objectStorage.ts";
import type { FileId } from "@pitchou/types/database/public/File.ts";
import { trackNewImport } from "../synchronization-ds/importTransaction.ts";
import { DemarcheNumeriqueRequestError } from "@pitchou/server/demarche-numerique/queryGraphQL.ts";
import { runSynchronization } from "./run.ts";

const mocks = vi.hoisted(() => ({
  synchronize: vi.fn(),
  transaction: vi.fn(),
  commit: vi.fn(),
  record: vi.fn(),
  dispatch: vi.fn(),
  close: vi.fn(),
}));
vi.mock("@pitchou/server/database.ts", () => ({
  directDatabaseConnection: { transaction: mocks.transaction },
  addDemarcheNumerique88444SynchronizationResult: mocks.record,
  closeDatabaseConnection: mocks.close,
}));
vi.mock("./checkpoint.ts", () => ({
  initializeCheckpoint: vi.fn(),
  readCheckpoint: async () => ({ scheduledStart: new Date(), pending: new Set() }),
  saveCheckpoint: vi.fn(),
  acquireSyncLock: async () => true,
}));
vi.mock("@pitchou/server/dossierNotificationEmails.ts", () => ({
  dispatchArrivalEmailsAfterCommit: mocks.dispatch,
}));
vi.mock("../synchronization-ds/synchronizeDemarcheNumerique.ts", () => ({
  synchronizeDemarcheNumerique: mocks.synchronize,
}));
beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset().mockResolvedValue(undefined);
  mocks.transaction.mockImplementation(async (run) => {
    const result = await run({ raw: async () => ({ rows: [{ locked: true }] }) });
    await mocks.commit();
    return result;
  });
  vi.stubEnv("DATABASE_URL", "postgresql://unused");
  vi.stubEnv("DEMARCHE_SIMPLIFIEE_API_TOKEN", "test");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const run = () => runSynchronization(["--IdSchemaDS", "derogation-especes-protegees"]);

test("the scheduler sees a failed synchronization and connections are closed", async () => {
  mocks.synchronize.mockRejectedValue(new Error("DN unavailable"));
  expect(await run()).toBe(1);
  expect(mocks.record).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
  expect(mocks.dispatch).not.toHaveBeenCalled();
  expect(mocks.close).toHaveBeenCalledOnce();
});

test("success and emails wait for commit", async () => {
  mocks.commit.mockImplementation(() => {
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });
  expect(await run()).toBe(0);
  expect(mocks.commit).toHaveBeenCalledOnce();
  expect(mocks.record).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  expect(mocks.dispatch).toHaveBeenCalledOnce();
});

test("a commit error reports failure but keeps files whose commit outcome is uncertain", async () => {
  const remove = vi.spyOn(storage, "deleteObject").mockResolvedValue();
  mocks.synchronize.mockImplementationOnce(async ({ transaction }) => {
    trackNewImport(transaction, "new-file" as FileId);
  });
  mocks.commit.mockRejectedValue(new Error("Commit failed"));
  expect(await run()).toBe(1);
  expect(remove).not.toHaveBeenCalled();
  expect(mocks.record).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ success: false }));
  expect(mocks.dispatch).not.toHaveBeenCalled();
});

test("a failure to save status still fails the command and closes connections", async () => {
  mocks.synchronize.mockRejectedValue(new Error("DN unavailable"));
  mocks.record.mockRejectedValue(new Error("Status unavailable"));
  expect(await run()).toBe(1);
  expect(vi.mocked(console.error).mock.calls).toEqual([
    ["Échec de la synchronisation · Synchronisation des dossiers"],
    ["Échec de la synchronisation · Enregistrement du résultat"],
  ]);
  expect(mocks.close).toHaveBeenCalledOnce();
});

test("failure to open the transaction is reported and connections are closed", async () => {
  mocks.transaction.mockRejectedValue(new Error("Connection unavailable"));
  expect(await run()).toBe(1);
  expect(mocks.record).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
  expect(mocks.synchronize).not.toHaveBeenCalled();
  expect(mocks.close).toHaveBeenCalledOnce();
});

test("a status failure after commit does not falsely report that data rolled back", async () => {
  mocks.record.mockRejectedValue(new Error("Status unavailable"));
  expect(await run()).toBe(1);
  expect(mocks.commit).toHaveBeenCalledOnce();
  expect(mocks.record).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ success: true }));
  expect(mocks.close).toHaveBeenCalledOnce();
});

test("only the stage reaches the console and result row when an error contains dossier data", async () => {
  mocks.synchronize.mockRejectedValue(
    new Error("insert into dossier values ('Nom privé') - dossier name: Nom privé", {
      cause: new Error("https://example.invalid/signed?secret=synthetic"),
    }),
  );
  await run();
  const expected = "Échec de la synchronisation · Synchronisation des dossiers";
  expect(mocks.record).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ success: false, error: expected }),
  );
  expect(console.error).toHaveBeenCalledExactlyOnceWith(expected);
});

test("database close failures keep raw errors out of the worker output", async () => {
  mocks.close.mockRejectedValue(new Error("postgresql://private:secret@example.invalid/database"));
  expect(await run()).toBe(1);
  expect(console.error).toHaveBeenCalledExactlyOnceWith(
    "Échec de la synchronisation · Fermeture de la connexion à la base de données",
  );
});

test("keeps the safe status from a failed Démarches Numériques request", async () => {
  const message = "Échec de la requête Démarches Numériques (HTTP 503).";
  mocks.synchronize.mockRejectedValue(new DemarcheNumeriqueRequestError(message));
  await run();
  expect(console.error).toHaveBeenCalledExactlyOnceWith(message);
  expect(mocks.record).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ success: false, error: message }),
  );
});

test("an invalid schema reports a configuration failure without printing its input", async () => {
  expect(await runSynchronization(["--IdSchemaDS", "unknown-test-schema"])).toBe(1);
  expect(console.error).toHaveBeenCalledExactlyOnceWith(
    "Échec de la synchronisation · Configuration de la synchronisation",
  );
  expect(mocks.transaction).not.toHaveBeenCalled();
  expect(mocks.record).not.toHaveBeenCalled();
  expect(mocks.close).toHaveBeenCalledOnce();
});

test.each(["", "bad-date"])(
  "rejects an invalid manual date instead of running the scheduler: %s",
  async (date) => {
    expect(
      await runSynchronization([
        "--IdSchemaDS",
        "derogation-especes-protegees",
        "--lastModified",
        date,
      ]),
    ).toBe(1);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.synchronize).not.toHaveBeenCalled();
  },
);
