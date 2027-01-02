import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { stagingTarget } from "../../scripts/stagingTarget.ts";
import { maintainStaging } from "../database/scripts/staging.ts";

const { app, host, port, database, bucket, endpoint } = stagingTarget;
const url = `postgres://${database}:dummy@${host}:${port}/${database}?sslmode=require`;
const cleanup = ["release", "close"];
const lockKey = [185901, 1];
const reset = ["reset", "--confirm=" + app, "--maintenance=test"];
const steps = [
  "lock",
  "database",
  "endpoint",
  `aws --endpoint-url ${endpoint} s3api head-bucket --bucket ${bucket}`,
  "DROP SCHEMA public CASCADE",
  "DROP SCHEMA IF EXISTS onagre_import CASCADE",
  "CREATE SCHEMA public",
  `aws --endpoint-url ${endpoint} s3 rm s3://${bucket} --recursive --only-show-errors`,
  "migrate",
  "seed",
  "close seed pool",
];
const mocks = vi.hoisted(() => ({
  step: vi.fn(),
  connect: vi.fn(),
  lock: vi.fn(),
  checkSession: vi.fn(),
  acquired: true,
  seedEmail: undefined as string | undefined,
  database: "",
  endpoint: "",
}));

vi.mock("node:child_process", () => ({
  execFileSync: (program: string, args: string[]) => mocks.step([program, ...args].join(" ")),
}));
vi.mock("@pitchou/server/objectStorage.ts", () => ({
  getObjectStorageClient: () => ({
    config: {
      serviceConfiguredEndpoint: async () => {
        mocks.step("endpoint");
        return mocks.endpoint;
      },
    },
  }),
}));
vi.mock("@pitchou/server/database/connection.ts", () => ({
  closeDatabaseConnection: () => mocks.step("close seed pool"),
}));
vi.mock("knex", () => ({
  default: (config: unknown) => {
    mocks.connect(config);
    return {
      client: {
        acquireConnection: async () => ({
          query: async (sql: string, bindings: number[]) => {
            if (sql === "select 1") return mocks.checkSession();
            if (sql.startsWith("set lock_timeout")) return mocks.step(sql);
            mocks.lock(sql, bindings);
            mocks.step("lock");
            return { rows: [{ acquired: mocks.acquired }] };
          },
        }),
        releaseConnection: async () => mocks.step("release"),
      },
      raw: async () => {
        mocks.step("database");
        return { rows: [{ name: mocks.database, username: database }] };
      },
      transaction: async (run: (trx: unknown) => Promise<void>) =>
        run({ raw: async (sql: string) => mocks.step(sql) }),
      migrate: { latest: () => mocks.step("migrate") },
      seed: {
        run: () => {
          mocks.seedEmail = process.env.SEED_EMAIL;
          mocks.step("seed");
        },
      },
      destroy: () => mocks.step("close"),
    };
  },
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP", app);
  vi.stubEnv("PITCHOU_STAGING_RESET", "test");
  vi.stubEnv("PITCHOU_ADMIN_EMAILS", "admin@example.org");
  vi.stubEnv("SEED_EMAIL", undefined);
  vi.stubEnv("PITCHOU_APP", "instructeur");
  vi.stubEnv("PUBLIC_PITCHOU_ENV", "staging");
  vi.stubEnv("STAGING_EMAIL_ALLOWLIST", "test@example.org");
  vi.stubEnv("DATABASE_URL", url);
  vi.stubEnv("S3_BUCKET", bucket);
  vi.stubEnv("AWS_ENDPOINT_URL_S3", endpoint);
  mocks.acquired = true;
  mocks.database = database;
  mocks.endpoint = endpoint;
});
afterEach(() => vi.unstubAllEnvs());

test("startup migrates without storage access or seed configuration", async () => {
  vi.stubEnv("S3_BUCKET", undefined);
  vi.stubEnv("PITCHOU_ADMIN_EMAILS", undefined);
  await maintainStaging(["migrate"]);
  expect(mocks.lock).toHaveBeenCalledWith(expect.stringContaining("pg_advisory_lock("), lockKey);
  const startup = ["lock", "migrate", ...cleanup];
  expect(mocks.step.mock.calls.flat()).toEqual(["set lock_timeout = '30s'", ...startup]);
});
test("only a confirmed reset clears both schemas and files before migrating and seeding", async () => {
  await maintainStaging(reset);
  const tryLock = expect.stringContaining("pg_try_advisory_lock(");
  expect(mocks.lock).toHaveBeenCalledWith(tryLock, lockKey);
  expect(mocks.connect).toHaveBeenCalledWith(expect.objectContaining({ connection: url }));
  expect(mocks.step.mock.calls.flat()).toEqual([...steps, ...cleanup]);
});
test("an explicit demo account can restore admin access without a team list", async () => {
  vi.stubEnv("PITCHOU_ADMIN_EMAILS", undefined);
  vi.stubEnv("SEED_EMAIL", " Demo@example.org ");
  await maintainStaging(reset);
  expect(mocks.seedEmail).toBe("demo@example.org");
  expect(process.env.SEED_EMAIL).toBe(" Demo@example.org ");
});
test.each([[], ["reset"], ["reset", "--confirm=pitchou"], ["migrate", ...reset]])(
  "invalid or unconfirmed command is refused (%s)",
  async (...args) => {
    await expect(maintainStaging(args)).rejects.toThrow();
    expect(mocks.connect).not.toHaveBeenCalled();
  },
);
test.each([
  ["PITCHOU_ADMIN_EMAILS", " , , "],
  ["PITCHOU_ADMIN_EMAILS", "dev@localhost.local"],
  ["PITCHOU_ADMIN_EMAILS", "invalid"],
  ["APP", "pitchou"],
  ["PITCHOU_STAGING_RESET", ""],
  ["PITCHOU_STAGING_RESET", "other"],
  ["PUBLIC_PITCHOU_ENV", "production"],
  ["PITCHOU_APP", "admin"],
  ["STAGING_EMAIL_ALLOWLIST", ""],
  ["DATABASE_URL", url.replace(host, "other.test")],
  ["DATABASE_URL", url + "&host=other.test"],
  ["DATABASE_URL", "invalid"],
  ["AWS_ENDPOINT_URL_S3", endpoint + "/other"],
  ["S3_BUCKET", "other"],
])("a mismatched %s blocks reset before connecting", async (key, value) => {
  vi.stubEnv(key, value);
  await expect(maintainStaging(reset)).rejects.toThrow();
  expect(mocks.connect).not.toHaveBeenCalled();
});
test("reset refuses overlapping maintenance", async () => {
  mocks.acquired = false;
  await expect(maintainStaging(reset)).rejects.toThrow("already running");
  expect(mocks.step.mock.calls.flat()).toEqual(["lock", ...cleanup]);
});
test("a lost lock connection after the bucket check stops all deletions", async () => {
  mocks.checkSession.mockRejectedValueOnce(new Error("disconnected"));
  await expect(maintainStaging(reset)).rejects.toThrow("disconnected");
  expect(mocks.step.mock.calls.flat()).toEqual([...steps.slice(0, 4), ...cleanup]);
});
test.each(["database", "endpoint"] as const)(
  "checks the effective %s before deleting",
  async (key) => {
    mocks[key] = "unexpected";
    await expect(maintainStaging(reset)).rejects.toThrow();
    const beforeFailure = steps.slice(0, steps.indexOf(key) + 1);
    expect(mocks.step.mock.calls.flat()).toEqual([...beforeFailure, ...cleanup]);
  },
);
test.each(steps.slice(3, 10))("a failure during %s stops the reset", async (failure) => {
  mocks.step.mockImplementation((step) => {
    if (step === failure) throw new Error("failed");
  });
  await expect(maintainStaging(reset)).rejects.toThrow("failed");
  expect(mocks.step.mock.calls.flat()).toEqual([
    ...steps.slice(0, steps.indexOf(failure) + 1),
    ...(failure === "seed" ? ["close seed pool"] : []),
    "release",
    "close",
  ]);
});

test("preflight checks both services without writing or starting overlapping maintenance", async () => {
  await expect(maintainStaging(["check"])).rejects.toThrow("already paused");
  vi.stubEnv("PITCHOU_STAGING_RESET", undefined);
  await maintainStaging(["check"]);
  expect(mocks.step.mock.calls.flat()).toEqual([...steps.slice(1, 4), "close"]);
});

test("Admin can only check the shared database", async () => {
  vi.stubEnv("APP", stagingTarget.admin);
  vi.stubEnv("PITCHOU_APP", "admin");
  await expect(maintainStaging(reset)).rejects.toThrow();
  await maintainStaging(["check-admin"]);
  expect(mocks.step.mock.calls.flat()).toEqual(["database", "close"]);
  vi.stubEnv("DATABASE_URL", url.replace(host, "other.test"));
  await expect(maintainStaging(["check-admin"])).rejects.toThrow();
});
