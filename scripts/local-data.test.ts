import { strict as assert } from "node:assert";
import { test } from "node:test";
import { dbUrl, fixture, s3Endpoint } from "./local-data/testFixture.ts";

test("reset checks both services, then clears, migrates and seeds the pinned local targets", (t) => {
  const result = fixture(t)("data-reset", {
    AWS_ENDPOINT_URL: "https://generic.fixture.invalid",
    AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: "true",
    AWS_PROFILE: "fixture",
    AWS_ACCESS_KEY_ID: "fixture-key",
    HTTPS_PROXY: "http://proxy.fixture.invalid",
    PGOPTIONS: "-c search_path=fixture",
    PGSERVICE: "fixture",
    COMPOSE_PROJECT_NAME: "fixture",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(
    result.calls.map(({ command, args }) => {
      if (command === "psql") return args.at(-1);
      if (command === "aws") return args[3];
      if (command === "corepack") return args.at(-3);
      return args[2] ?? command;
    }),
    [
      "docker",
      "--format",
      "compose",
      "inspect",
      "compose",
      "inspect",
      "SELECT 1",
      "head-bucket",
      "DROP SCHEMA public CASCADE; CREATE SCHEMA public;",
      "rm",
      "migrate:latest",
      "seed:run",
    ],
  );
  for (const { command, args, env } of result.writes) {
    assert.equal(env.DATABASE_URL, dbUrl);
    assert.equal(env.AWS_ENDPOINT_URL_S3, s3Endpoint);
    assert.equal(env.S3_BUCKET, "pitchou-dev");
    assert.equal(env.AWS_ACCESS_KEY_ID, "rustfsadmin");
    assert.equal(env.AWS_CONFIG_FILE, "/dev/null");
    for (const key of [
      "AWS_ENDPOINT_URL",
      "AWS_IGNORE_CONFIGURED_ENDPOINT_URLS",
      "AWS_PROFILE",
      "HTTPS_PROXY",
      "PGOPTIONS",
      "PGSERVICE",
    ]) {
      assert.equal(env[key], undefined);
    }
    if (command === "aws") assert.deepEqual(args.slice(0, 2), ["--endpoint-url", s3Endpoint]);
    if (command === "psql") assert.ok(args.includes(dbUrl));
  }
  assert.ok(
    result.calls
      .filter(({ command }) => command === "docker")
      .every(({ env }) => !env.COMPOSE_PROJECT_NAME),
  );
});

test("paired recipes refuse invalid settings or missing local services before writes", (t) => {
  const run = fixture(t);
  for (const recipe of ["data-clear", "data-reset", "data-seed"]) {
    for (const [env, mode] of [
      [{ DATABASE_URL: `${dbUrl}?application_name=other` }, ""],
      [{ AWS_ENDPOINT_URL_S3: "https://storage.fixture.invalid" }, ""],
      [{ S3_BUCKET: "other-bucket" }, ""],
      [{ DOCKER_HOST: "tcp://docker.fixture.invalid:2375" }, ""],
      [{}, "remote"],
      [{}, "wrong-s3-checkout"],
      [{}, "wildcard"],
      [{}, "wrong-port"],
      [{}, "unavailable-db"],
      [{}, "missing-bucket"],
    ] satisfies [NodeJS.ProcessEnv, string][]) {
      const result = run(recipe, env, mode);
      assert.equal(result.status, 1, `${recipe} ${mode} ${result.stderr}`);
      assert.doesNotMatch(result.stderr, /dev_password/u);
      assert.deepEqual(result.writes, []);
    }
  }
});

test("clear and seed support the default Compose ports", (t) => {
  const run = fixture(t, false);
  const clear = run("data-clear");
  assert.equal(clear.status, 0, clear.stderr);
  assert.deepEqual(
    clear.writes.map(({ command }) => command),
    ["psql", "aws"],
  );

  const seed = run("data-seed");
  assert.equal(seed.status, 0, seed.stderr);
  assert.deepEqual(
    seed.writes.map(({ command, args }) => [command, args.at(-3)]),
    [["corepack", "seed:run"]],
  );
  assert.equal(seed.writes[0]?.env.AWS_ENDPOINT_URL_S3, "http://127.0.0.1:9000");
});

test("standalone migrations verify PostgreSQL without S3 settings or commands", (t) => {
  const run = fixture(t);
  for (const action of ["down", "latest", "up"]) {
    const recipe = `db-migrate-${action}`;
    const result = run(recipe, { AWS_ENDPOINT_URL_S3: "", S3_BUCKET: "" }, "wrong-s3-checkout");
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(
      result.writes.map(({ command, args }) => [command, args.at(-3)]),
      [["corepack", `migrate:${action}`]],
    );
    assert.equal(result.writes[0]?.env.DATABASE_URL, dbUrl);
    assert.equal(result.writes[0]?.env.S3_BUCKET, undefined);
    assert.ok(result.calls.every(({ command, args }) => command !== "aws" && !args.includes("s3")));
    const invalid = run(recipe, { DATABASE_URL: "postgresql://fixture.invalid/remote" });
    assert.equal(invalid.status, 1);
    assert.deepEqual(invalid.calls, []);
    const otherCheckout = run(recipe, {}, "wrong-db-checkout");
    assert.equal(otherCheckout.status, 1);
    assert.deepEqual(otherCheckout.writes, []);
  }
});
