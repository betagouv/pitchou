import { spawn, type ChildProcess } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import path from "node:path";
import { INTEGRATION_DB_NAME, databaseUrl, makeAdminKnex, makeKnex } from "./db.ts";
import { initTestS3, type TestS3Credentials } from "./init-test-s3.ts";
import { TEST_EMAIL_ENVIRONMENT } from "./emailEnvironment.ts";

export const INTEGRATION_PORT = 32649;
export const INTEGRATION_BASE_URL = `http://127.0.0.1:${INTEGRATION_PORT}`;
export const TEST_ADMIN_EMAIL = "admin@pitchou.test";

const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..", "..");

let kitProcess: ChildProcess | undefined;
let adminProcess: ChildProcess | undefined;
export const ADMIN_BASE_URL = "http://127.0.0.1:32650";

async function dropAndCreateDb(dbName: string): Promise<void> {
  const admin = makeAdminKnex();
  try {
    await admin.raw(
      `SELECT pg_terminate_backend(pid)
         FROM pg_stat_activity
        WHERE datname = ? AND pid <> pg_backend_pid()`,
      [dbName],
    );
    await admin.raw(`DROP DATABASE IF EXISTS ??`, [dbName]);
    await admin.raw(`CREATE DATABASE ??`, [dbName]);
  } finally {
    await admin.destroy();
  }
}

async function runMigrations(dbName: string): Promise<void> {
  process.env.DATABASE_URL = databaseUrl(dbName);
  const knexfile = (await import(path.join(repoRoot, "libs", "database", "knexfile.ts"))).default;
  const db = makeKnex(dbName);
  try {
    await db.migrate.latest({
      ...knexfile.production.migrations,
      directory: path.join(repoRoot, "libs", "database", "migrations"),
    });
  } finally {
    await db.destroy();
  }
}

async function waitForKitReady(
  url: string,
  child: ChildProcess,
  timeoutMs = 60_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null)
      throw new Error("Application exited before readiness");
    try {
      const res = await fetch(url, { method: "GET", signal: AbortSignal.timeout(1000) });
      if (res.status < 500) return;
    } catch (e) {
      lastError = e;
    }
    await sleep(250);
  }
  throw new Error(`Kit server did not start in ${timeoutMs}ms: ${String(lastError)}`);
}

function spawnKit(
  dbName: string,
  port: number,
  s3: TestS3Credentials,
  app = "instructeur",
): ChildProcess {
  const child = spawn("node", [`apps/${app}/build/index.js`], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      // Runtime changes must not override either origin check's build configuration.
      ORIGIN: "https://runtime-origin.invalid",
      ORIGIN_ADMIN: "https://runtime-admin.invalid",
      ORIGIN_INSTRUCTEUR: "https://runtime-instructeur.invalid",
      DATABASE_URL: databaseUrl(dbName),
      NODE_ENV: "production",
      // These tests exercise credential quotas and audit behavior independently of server load.
      EXTERNAL_API_REQUESTS_PER_SECOND: "1000",
      EXTERNAL_API_REQUEST_BURST: "1000",
      PITCHOU_ADMIN_EMAILS: TEST_ADMIN_EMAIL,
      DEMARCHE_SIMPLIFIEE_API_TOKEN: "test",
      ...TEST_EMAIL_ENVIRONMENT,
      KEY_CHIFFREMENT_DONNEES_INSTRUCTIONS_DOSSIER:
        process.env.KEY_CHIFFREMENT_DONNEES_INSTRUCTIONS_DOSSIER ??
        "testtesttesttesttesttesttesttesttesttest",
      ADMIN_SESSION_SECRET: "integration-test-session-secret-at-least-32-characters",
      PUBLIC_SITE_URL_ADMIN: ADMIN_BASE_URL,
      PUBLIC_SITE_URL_PITCHOU: `http://127.0.0.1:${port}`,
      AWS_ENDPOINT_URL_S3: s3.endpoint,
      AWS_REGION: s3.region,
      AWS_ACCESS_KEY_ID: s3.accessKeyId,
      AWS_SECRET_ACCESS_KEY: s3.secretAccessKey,
      S3_BUCKET: s3.bucket,
    },
    stdio: ["ignore", "inherit", "inherit"],
  });
  child.on("exit", (code, signal) => {
    if (code !== 0 && code !== null) {
      console.error(`Kit server exited with code ${code} (signal ${signal})`);
    }
  });
  return child;
}

async function teardown() {
  if (adminProcess && adminProcess.exitCode === null) {
    adminProcess.kill("SIGTERM");
    await new Promise<void>((resolve) => {
      adminProcess!.once("exit", () => resolve());
      setTimeout(() => {
        adminProcess?.kill("SIGKILL");
        resolve();
      }, 3000);
    });
  }
  if (kitProcess && kitProcess.exitCode === null) {
    kitProcess.kill("SIGTERM");
    await new Promise<void>((resolve) => {
      if (!kitProcess) {
        resolve();
        return;
      }
      kitProcess.once("exit", () => resolve());
      setTimeout(() => {
        kitProcess?.kill("SIGKILL");
        resolve();
      }, 3000);
    });
  }
  const admin = makeAdminKnex();
  try {
    await admin.raw(
      `SELECT pg_terminate_backend(pid)
           FROM pg_stat_activity
          WHERE datname = ? AND pid <> pg_backend_pid()`,
      [INTEGRATION_DB_NAME],
    );
    await admin.raw(`DROP DATABASE IF EXISTS ??`, [INTEGRATION_DB_NAME]);
  } finally {
    await admin.destroy();
  }
}

export default async function setup() {
  try {
    await dropAndCreateDb(INTEGRATION_DB_NAME);
    await runMigrations(INTEGRATION_DB_NAME);
    const s3 = await initTestS3();
    kitProcess = spawnKit(INTEGRATION_DB_NAME, INTEGRATION_PORT, s3);
    await waitForKitReady(INTEGRATION_BASE_URL, kitProcess);
    adminProcess = spawnKit(INTEGRATION_DB_NAME, 32650, s3, "admin");
    await waitForKitReady(ADMIN_BASE_URL, adminProcess);
    return teardown;
  } catch (error) {
    try {
      await teardown();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "Test setup and cleanup failed", {
        cause: cleanupError,
      });
    }
    throw error;
  }
}
