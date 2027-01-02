import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import knex, { type Knex } from "knex";
import { assertStagingTarget, stagingTarget } from "../../../scripts/stagingTarget.ts";
import config from "../knexfile.ts";

const maintenanceLock = [185901, 1];

function checkResetTarget() {
  // A restart no longer seeds accounts. Reject a reset with only the local demo login.
  const admins = (process.env.PITCHOU_ADMIN_EMAILS ?? "").split(",").map((email) => email.trim());
  admins.push(process.env.SEED_EMAIL?.trim() ?? "");
  if (
    !admins.some(
      (email) =>
        /^[^@,\s]+@[^@,\s]+\.[^@,\s]+$/u.test(email) &&
        email.toLowerCase() !== "dev@localhost.local",
    )
  )
    throw new Error("Configure a staging administrator in PITCHOU_ADMIN_EMAILS or SEED_EMAIL.");

  // URL parsing errors can include credentials. Never print the input.
  let url: URL;
  try {
    url = assertStagingTarget(process.env);
  } catch {
    throw new Error("Check the staging database, bucket and email allowlist.");
  }
  if (
    process.env.APP !== stagingTarget.app ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    [...url.searchParams.keys()].some((key) => key !== "sslmode") ||
    url.hash ||
    process.env.AWS_ENDPOINT_URL_S3?.replace(/\/$/u, "") !== stagingTarget.endpoint
  ) {
    throw new Error("Unexpected staging reset target.");
  }
}

async function reset(db: Knex, checkSession: () => Promise<unknown>) {
  const { database, endpoint, bucket } = stagingTarget;
  const {
    rows: [target],
  } = await db.raw("select current_database() as name, current_user as username");
  if (target.name !== database || target.username !== database)
    throw new Error("Connected to an unexpected database.");

  // Check the SDK used by the seeds as well as the CLI used for deletion.
  const { getObjectStorageClient } = await import("@pitchou/server/objectStorage.ts");
  const configured = await getObjectStorageClient().config.serviceConfiguredEndpoint?.();
  if (configured?.replace(/\/$/u, "") !== endpoint)
    throw new Error("Unexpected staging storage endpoint.");
  const aws = (...args: string[]) =>
    execFileSync("aws", ["--endpoint-url", endpoint, ...args], { stdio: "inherit" });
  aws("s3api", "head-bucket", "--bucket", bucket);

  await checkSession();
  await db.transaction(async (trx) => {
    await trx.raw("DROP SCHEMA public CASCADE");
    await trx.raw("DROP SCHEMA IF EXISTS onagre_import CASCADE");
    await trx.raw("CREATE SCHEMA public");
  });
  await checkSession();
  aws("s3", "rm", "s3://" + bucket, "--recursive");
  await checkSession();
  await db.migrate.latest();
  const { closeDatabaseConnection } = await import("@pitchou/server/database/connection.ts");
  const seedEmail = process.env.SEED_EMAIL;
  try {
    await checkSession();
    // Match the administrator addresses normalized by the local users migration.
    if (seedEmail) process.env.SEED_EMAIL = seedEmail.trim().toLowerCase();
    await db.seed.run();
  } finally {
    if (seedEmail) process.env.SEED_EMAIL = seedEmail;
    await closeDatabaseConnection();
  }
}

export async function maintainStaging(args: string[]) {
  if (process.env.PUBLIC_PITCHOU_ENV !== "staging" || process.env.PITCHOU_APP !== "instructeur")
    throw new Error("Only the staging Instructeur app can run this command.");
  const isReset =
    args.length === 2 && args[0] === "reset" && args[1] === "--confirm=" + stagingTarget.app;
  if (isReset) checkResetTarget();
  else if (args.length !== 1 || args[0] !== "migrate")
    throw new Error("Expected migrate or an explicitly confirmed staging reset.");

  const db = knex({ ...config.staging, connection: process.env.DATABASE_URL });
  try {
    // A transaction held open here blocks CREATE INDEX CONCURRENTLY in the migrations.
    // Reserve a session until the work ends, then close the pool to release its lock.
    const session = await db.client.acquireConnection();
    try {
      if (isReset) {
        const {
          rows: [result],
        } = await session.query("select pg_try_advisory_lock($1, $2) as acquired", maintenanceLock);
        if (!result.acquired) throw new Error("Staging maintenance is already running.");
        await reset(db, () => session.query("select 1"));
      } else {
        // Several containers can start at once during deployment.
        await session.query("set lock_timeout = '30s'");
        await session.query("select pg_advisory_lock($1, $2)", maintenanceLock);
        await db.migrate.latest();
      }
    } finally {
      await db.client.releaseConnection(session);
    }
  } finally {
    await db.destroy();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await maintainStaging(process.argv.slice(2));
}
