import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Knex } from "knex";
import { runSynchronization } from "../../../../libs/worker/sync-demarche-numerique/run.ts";
import { expectDatabaseWaiter } from "../helpers/databaseLocks.ts";
import { db } from "../setup/db.ts";

const mocks = vi.hoisted(() => ({
  synchronize: vi.fn(),
  record: vi.fn(),
  dispatch: vi.fn(),
}));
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

const scheduled = ["--IdSchemaDS", "derogation-especes-protegees"];
const manual = [...scheduled, "--lastModified", "2024-01-01T00:00:00Z"];

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("DATABASE_URL", "postgresql://unused");
  vi.stubEnv("DEMARCHE_SIMPLIFIEE_API_TOKEN", "test");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function holdImport(args: string[], fail = false) {
  const started = Promise.withResolvers<number>();
  const release = Promise.withResolvers<void>();
  mocks.synchronize.mockImplementationOnce(
    async ({ transaction }: { transaction: Knex.Transaction }) => {
      const { rows } = await transaction.raw("select pg_backend_pid() as pid");
      started.resolve(rows[0].pid);
      await release.promise;
      if (fail) throw new Error("DN unavailable");
    },
  );
  const done = runSynchronization(args);
  const pid = await Promise.race([
    started.promise,
    done.then(() => {
      throw new Error("Sync stopped before the import started");
    }),
  ]);
  return { pid, done, release: release.resolve };
}

test("a scheduled run skips an active backfill without claiming success or sending emails", async () => {
  const checkpoint = new Date(Date.now() - 24 * 60 * 60 * 1000);
  await db("demarche_numerique_synchronization_state").insert({
    demarche_number: 88444,
    scheduled_checkpoint: checkpoint,
  });
  const active = await holdImport(manual);
  try {
    expect(await runSynchronization(scheduled)).toBe(0);
    expect(mocks.synchronize).toHaveBeenCalledOnce();
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
    // The sync lock must leave the dossier access lock free while DN is being read.
    const { rows } = await db.raw("select pg_try_advisory_xact_lock(2105102026) as available");
    expect(rows[0].available).toBe(true);
  } finally {
    active.release();
    await active.done;
  }
  expect(await active.done).toBe(0);
  expect(await runSynchronization(scheduled)).toBe(0);
  expect(mocks.synchronize).toHaveBeenCalledTimes(2);
  expect(mocks.synchronize).toHaveBeenLastCalledWith(
    expect.objectContaining({ lastModified: checkpoint }),
  );
  expect(mocks.record).toHaveBeenCalledTimes(2);
  expect(mocks.dispatch).toHaveBeenCalledTimes(2);
});

test("a manual backfill waits for a scheduled run and can proceed after rollback", async () => {
  const active = await holdImport(scheduled, true);
  const waiting = runSynchronization(manual);
  try {
    await expectDatabaseWaiter(active.pid, "%pg_advisory_xact_lock%");
    expect(mocks.synchronize).toHaveBeenCalledOnce();
  } finally {
    active.release();
    await Promise.all([active.done, waiting]);
  }
  expect(await active.done).toBe(1);
  expect(await waiting).toBe(0);
  expect(mocks.synchronize).toHaveBeenLastCalledWith(
    expect.objectContaining({ lastModified: new Date(manual[3]) }),
  );
  expect(mocks.dispatch).toHaveBeenCalledOnce();
});

test("a long import resumes from its start, then returns to the usual twelve-hour overlap", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const start = new Date("2026-12-01T10:00:00Z");
  vi.setSystemTime(start);
  mocks.synchronize.mockImplementationOnce(async () => {
    vi.setSystemTime(new Date("2026-12-02T11:00:00Z"));
  });
  expect(await runSynchronization(scheduled)).toBe(0);
  expect(await runSynchronization(scheduled)).toBe(0);
  expect(mocks.synchronize).toHaveBeenLastCalledWith(
    expect.objectContaining({ lastModified: start }),
  );

  vi.setSystemTime(new Date("2026-12-02T11:10:00Z"));
  expect(await runSynchronization(scheduled)).toBe(0);
  expect(mocks.synchronize).toHaveBeenLastCalledWith(
    expect.objectContaining({ lastModified: new Date("2026-12-01T23:10:00Z") }),
  );
});

test("a failed first sync and a manual backfill leave the original scheduled window intact", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
  mocks.synchronize.mockRejectedValueOnce(new Error("DN unavailable"));
  expect(await runSynchronization(scheduled)).toBe(1);
  vi.setSystemTime(new Date("2026-12-03T12:00:00Z"));
  expect(await runSynchronization(manual)).toBe(0);
  expect(await runSynchronization(scheduled)).toBe(0);
  expect(mocks.synchronize).toHaveBeenLastCalledWith(
    expect.objectContaining({ lastModified: new Date("2026-12-01T00:00:00Z") }),
  );
});
