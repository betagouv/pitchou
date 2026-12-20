import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { databaseTarget, storageTarget, verifyLocalServices } from "./local-data/targets.ts";

const root = realpathSync(resolve(import.meta.dirname, ".."));
const operations = ["clear", "reset", "seed", "migrate:down", "migrate:latest", "migrate:up"];

function run(operation: string | undefined) {
  if (!operation || !operations.includes(operation)) {
    throw new Error("Select a local data or migration recipe with just.");
  }

  const database = databaseTarget(process.env.DATABASE_URL);
  const storage = operation.startsWith("migrate:")
    ? undefined
    : storageTarget(process.env.AWS_ENDPOINT_URL_S3, process.env.S3_BUCKET);
  const dbService = { name: "db" as const, containerPort: 5432, hostPort: database.port };
  verifyLocalServices(
    root,
    storage
      ? [dbService, { name: "s3", containerPort: 9000, hostPort: storage.port }]
      : [dbService],
  );

  const env = commandEnvironment(database.url, storage);
  const exec = (command: string, args: string[]) => {
    try {
      execFileSync(command, args, { cwd: root, env, stdio: "inherit" });
    } catch (cause) {
      // The default error includes all arguments, including the database URL.
      throw new Error(`${command} failed. Check the command output above.`, { cause });
    }
  };
  const psql = (sql: string) =>
    exec("psql", [
      "--no-psqlrc",
      "--set=ON_ERROR_STOP=1",
      "--dbname",
      database.url,
      "--command",
      sql,
    ]);
  const knex = (action: string) =>
    exec("corepack", [
      "pnpm",
      "--filter",
      "@pitchou/database",
      "exec",
      "node",
      "--import",
      "tsx",
      "./node_modules/knex/bin/cli.js",
      action,
      "--env",
      "docker_dev",
    ]);

  if (!storage) {
    knex(operation);
    return;
  }

  const aws = (args: string[]) => exec("aws", ["--endpoint-url", storage.endpoint, ...args]);
  psql("SELECT 1");
  aws(["s3api", "head-bucket", "--bucket", storage.bucket]);
  if (operation === "clear" || operation === "reset") {
    psql("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    aws(["s3", "rm", `s3://${storage.bucket}`, "--recursive"]);
  }
  if (operation === "reset") knex("migrate:latest");
  if (operation !== "clear") knex("seed:run");
}

function commandEnvironment(databaseUrl: string, storage?: ReturnType<typeof storageTarget>) {
  // Give the clients only the selected targets and the settings needed to run locally.
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    COREPACK_HOME: process.env.COREPACK_HOME,
    COREPACK_ENABLE_NETWORK: process.env.COREPACK_ENABLE_NETWORK,
    DATABASE_URL: databaseUrl,
    PGCONNECT_TIMEOUT: "5",
    PITCHOU_ADMIN_EMAILS: process.env.PITCHOU_ADMIN_EMAILS,
    SEED_EMAIL: process.env.SEED_EMAIL,
    SEED_ORIGIN: process.env.SEED_ORIGIN,
    ...(storage && {
      S3_BUCKET: storage.bucket,
      AWS_ENDPOINT_URL_S3: storage.endpoint,
      AWS_REGION: "us-east-1",
      AWS_DEFAULT_REGION: "us-east-1",
      AWS_ACCESS_KEY_ID: "rustfsadmin",
      AWS_SECRET_ACCESS_KEY: "rustfsadmin",
      AWS_CONFIG_FILE: "/dev/null",
      AWS_SHARED_CREDENTIALS_FILE: "/dev/null",
      AWS_EC2_METADATA_DISABLED: "true",
    }),
  };
}

try {
  run(process.argv[2]);
} catch (error) {
  console.error(
    `Local data recipe failed: ${error instanceof Error ? error.message : "unknown error"}`,
  );
  process.exitCode = 1;
}
