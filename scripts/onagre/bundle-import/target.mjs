import { connectDatabase } from "../local-import/connection.mjs";

import { assertStagingTarget, stagingTarget } from "../../stagingTarget.ts";

export { assertStagingTarget, stagingTarget };

function databaseName(env) {
  try {
    return decodeURIComponent(new URL(env.DATABASE_URL).pathname.slice(1));
  } catch {
    return undefined;
  }
}

/**
 * Production is recognised by the environment of the Scalingo `pitchou` instructeur app and by
 * the operator typing its database name, never by a hostname written in the code.
 */
export function assertProductionTarget(env, confirmedDatabase) {
  const refusals = [];
  if (env.APP !== "pitchou") refusals.push("APP is not the Scalingo app pitchou");
  if (env.PITCHOU_APP !== "instructeur") refusals.push("PITCHOU_APP is not instructeur");
  for (const name of ["PUBLIC_PITCHOU_ENV", "STAGING_EMAIL_ALLOWLIST"])
    if (env[name] !== undefined) refusals.push(`${name} is set`);
  const database = databaseName(env);
  if (!database) refusals.push("DATABASE_URL is missing or names no database");
  else if (confirmedDatabase !== database)
    refusals.push("--confirm-database does not name the DATABASE_URL database");
  if (!env.S3_BUCKET) refusals.push("S3_BUCKET is missing");
  else if (env.S3_BUCKET === stagingTarget.bucket) refusals.push("S3_BUCKET is the staging bucket");
  if (refusals.length > 0)
    throw new Error(`Refusing the production import: ${refusals.join("; ")}.`);
  return new URL(env.DATABASE_URL);
}

const scalingoDatabase = (url, port, database) => ({
  host: url.hostname,
  port: Number(port),
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  database,
  connectionTimeoutMillis: 5000,
  // Scalingo's private database certificate is reached over its network or an authenticated SSH tunnel.
  ssl: { rejectUnauthorized: false },
});

export async function connectStaging(env) {
  const url = assertStagingTarget(env);
  const tunnel = env.ONAGRE_STAGING_TUNNEL_PORT;
  if (tunnel && !/^\d{4,5}$/u.test(tunnel)) throw new Error("Invalid local SSH tunnel port");
  return connectDatabase(
    {
      ...scalingoDatabase(url, tunnel ?? url.port, stagingTarget.database),
      ...(tunnel ? { host: "127.0.0.1" } : {}),
    },
    { db: stagingTarget.database, username: stagingTarget.database },
  );
}

/** Runs only inside a Scalingo one-off container of the production app: there is no tunnel. */
export async function connectProduction(env, confirmedDatabase) {
  const url = assertProductionTarget(env, confirmedDatabase);
  return connectDatabase(
    scalingoDatabase(url, url.port || "5432", confirmedDatabase),
    { db: confirmedDatabase, username: decodeURIComponent(url.username) },
    "production",
  );
}

/** The bucket and endpoint of each target; production reads them from the app environment. */
export function storageTarget(env, environment) {
  if (environment === "staging") {
    assertStagingTarget(env);
    return { bucket: stagingTarget.bucket, endpoint: stagingTarget.endpoint };
  }
  if (environment === "production" && env.S3_BUCKET && env.S3_BUCKET !== stagingTarget.bucket)
    return { bucket: env.S3_BUCKET, endpoint: env.AWS_ENDPOINT_URL_S3 };
  throw new Error(`No object storage for the ${environment} import`);
}
