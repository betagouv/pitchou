import test from "node:test";
import assert from "node:assert/strict";
import { databaseTestClient, databaseTestsSkipped } from "./disposable.mjs";
import { databaseClient, initialize } from "./connection.mjs";

test(
  "commit failures are reported and a later transaction can still commit",
  { skip: databaseTestsSkipped },
  async () => {
    const client = await databaseTestClient();
    try {
      await client.begin();
      await client.query(`CREATE TEMP TABLE import_commit_check (
        value integer UNIQUE DEFERRABLE INITIALLY DEFERRED
      ) ON COMMIT DROP`);
      await client.query("INSERT INTO import_commit_check VALUES (1), (1)");
      await assert.rejects(client.finish(true), { code: "23505" });
      await client.begin();
      const result = await client.query(
        "SELECT to_regclass('pg_temp.import_commit_check') AS name",
      );
      assert.equal(result.rows[0].name, null);
      await client.query("CREATE TEMP TABLE import_commit_check(value integer) ON COMMIT DROP");
      await client.query("INSERT INTO import_commit_check VALUES (2)");
      await client.finish(true);
      await client.begin();
      await client.finish(false);
    } finally {
      await client.end();
    }
  },
);

test("only a client opened for production initializes a production import", async () => {
  const opened = (environment) => {
    const queries = [];
    const client = databaseClient({ destroy: async () => {} }, undefined, environment);
    return {
      queries,
      environment: client.environment,
      query: async (sql) => {
        queries.push(sql);
        return { rows: [] };
      },
    };
  };
  for (const [clientEnvironment, environment] of [
    [undefined, "production"],
    ["staging", "production"],
    ["production", "staging"],
    ["production", "development"],
    [undefined, "preview"],
  ]) {
    const client = opened(clientEnvironment);
    await assert.rejects(initialize(client, environment), /Unsupported import environment/u);
    assert.deepEqual(client.queries, []);
  }
  const production = opened("production");
  await initialize(production, "production");
  assert(production.queries.some((sql) => sql.includes("pitchou.environment")));
  const staging = opened(undefined);
  await initialize(staging, "staging");
});
