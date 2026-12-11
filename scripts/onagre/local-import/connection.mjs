import { createRequire } from "node:module";
const require = createRequire(new URL("../../../libs/server/package.json", import.meta.url));
const { types } = require("pg");
const knex = require("knex");
// Keep SQL calendar dates independent of the machine's timezone.
types.setTypeParser(1082, (value) => value);
const DEFAULT_LOCAL_PORT = "5434";
// The port may differ between developer machines; host, database and user stay pinned.
export function localTargetPort(env) {
  const port = env.ONAGRE_LOCAL_DB_PORT ?? DEFAULT_LOCAL_PORT;
  if (!/^[1-9][0-9]{0,4}$/u.test(port) || Number(port) > 65535)
    throw new Error("ONAGRE_LOCAL_DB_PORT must be a TCP port number.");
  return port;
}
export function assertLocalTarget(env) {
  const port = localTargetPort(env);
  const url = new URL(env.DATABASE_URL ?? "");
  if (
    env.NODE_ENV !== "development" ||
    env.PUBLIC_PITCHOU_ENV === "staging" ||
    !["localhost", "127.0.0.1"].includes(url.hostname) ||
    url.port !== port ||
    url.pathname !== "/especes_pro_3731" ||
    url.username !== "dev" ||
    url.search
  ) {
    throw new Error(
      `This importer only supports the declared local development database on port ${port} (set ONAGRE_LOCAL_DB_PORT to change it).`,
    );
  }
  return url.href;
}
export async function connect(env) {
  return connectDatabase(
    { connectionString: assertLocalTarget(env), connectionTimeoutMillis: 5000 },
    { db: "especes_pro_3731", username: "dev" },
  );
}
export async function connectDatabase(connection, expected, environment) {
  const db = knex({
    client: "pg",
    connection,
    pool: { min: 0, max: 1 },
  });
  const {
    rows: [identity],
  } = await db.raw("select current_database() as db, current_user as username");
  if (identity.db !== expected.db || identity.username !== expected.username) {
    await db.destroy();
    throw new Error("Unexpected database identity.");
  }
  return databaseClient(db, () => db.destroy(), environment);
}
/**
 * One import transaction at a time over a Knex instance; `close` releases the database. Only a
 * client opened for production, after the production guard, can initialize a production import.
 */
export function databaseClient(db, close = () => db.destroy(), environment = undefined) {
  let trx;
  return {
    environment,
    get trx() {
      if (!trx || trx.isCompleted()) throw new Error("An active import transaction is required");
      return trx;
    },
    async begin() {
      if (trx && !trx.isCompleted()) throw new Error("Transaction already active");
      trx = await db.transaction();
    },
    async query(sql, values) {
      // Existing prepared SQL and application routing share the transaction's pinned pg connection.
      const connection = await this.trx.client.acquireConnection();
      return connection.query(sql, values);
    },
    async finish(apply) {
      if (!trx) return;
      const current = trx;
      trx = undefined;
      if (!current.isCompleted()) await (apply ? current.commit() : current.rollback());
      // Knex reports COMMIT errors through executionPromise, not commit()'s query promise.
      await current.executionPromise;
    },
    async end() {
      try {
        await this.finish(false);
      } finally {
        await close();
      }
    },
  };
}
export async function initialize(client, environment = "development") {
  if (
    (client.environment === "production") !== (environment === "production") ||
    !["development", "staging", "production"].includes(environment)
  )
    throw new Error("Unsupported import environment");
  await client.query("SET LOCAL statement_timeout = '20s'");
  await client.query("SET LOCAL lock_timeout = '3s'");
  await client.query("SET LOCAL timezone = 'UTC'");
  await client.query("SELECT set_config('pitchou.environment', $1, true)", [environment]);
  await client.query("SELECT pg_advisory_xact_lock(2105102026)");
  await client.query("SELECT pg_advisory_xact_lock(27102026)");
  await client.query("CREATE SCHEMA IF NOT EXISTS onagre_import");
  await client.query(
    `COMMENT ON SCHEMA onagre_import IS 'Bookkeeping for the Onagre → Pitchou migration scripts (scripts/onagre). Tracks the identity of every imported record and the import progress. The application never reads it. Keep after the import: required to replay corrections, attach Onagre files later and know what the import wrote. Never drop; edit by hand only with the reviewed recipes of scripts/onagre/IMPORT-REFERENCE.md.'`,
  );
  await client.query(`CREATE TABLE IF NOT EXISTS onagre_import.identity (
    dossier_key text NOT NULL, source_key text NOT NULL, table_name text NOT NULL,
    target_id text NOT NULL, last_fields jsonb NOT NULL,
    PRIMARY KEY (dossier_key, source_key), UNIQUE (table_name, target_id)
  )`);
  await client.query(
    "COMMENT ON TABLE onagre_import.identity IS 'Import registry: links each imported Onagre item to its Pitchou row and keeps the last imported values.'",
  );
}
