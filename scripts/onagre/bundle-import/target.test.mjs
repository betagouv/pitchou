import test from "node:test";
import assert from "node:assert/strict";
import {
  assertProductionTarget,
  assertStagingTarget,
  stagingTarget,
  storageTarget,
} from "./target.mjs";

const target = stagingTarget;
const env = {
  PUBLIC_PITCHOU_ENV: "staging",
  PITCHOU_APP: "instructeur",
  STAGING_EMAIL_ALLOWLIST: "demo@example.org",
  DATABASE_URL: `postgres://${target.database}:secret@${target.host}:${target.port}/${target.database}?sslmode=require`,
  S3_BUCKET: target.bucket,
  AWS_ENDPOINT_URL_S3: target.endpoint,
};
test("accepts only the pinned staging target with email protection", () => {
  assert.equal(assertStagingTarget(env).hostname, target.host);
  for (const change of [
    { PUBLIC_PITCHOU_ENV: "production" },
    { PITCHOU_APP: "admin" },
    { STAGING_EMAIL_ALLOWLIST: "" },
    { STAGING_RESET_DATA: "true" },
    { S3_BUCKET: "pitchou-production" },
    { AWS_ENDPOINT_URL_S3: "https://example.org" },
    {
      DATABASE_URL: env.DATABASE_URL.replace(target.host, "production.internal"),
    },
    {
      DATABASE_URL: env.DATABASE_URL.replace(`/${target.database}?`, "/other?"),
    },
  ])
    assert.throws(() => assertStagingTarget({ ...env, ...change }));
});

const production = {
  APP: "pitchou",
  PITCHOU_APP: "instructeur",
  DATABASE_URL: "postgres://pitchou_1234:secret@db.example.test:31000/pitchou_1234?sslmode=prefer",
  S3_BUCKET: "pitchou-files",
};
const remove = (name) => (value) => {
  const copy = { ...value };
  delete copy[name];
  return copy;
};
const set = (change) => (value) => ({ ...value, ...change });

test("accepts the production app only with the database name the operator confirms", () => {
  assert.equal(assertProductionTarget(production, "pitchou_1234").pathname, "/pitchou_1234");
  assert.deepEqual(storageTarget(production, "production"), {
    bucket: "pitchou-files",
    endpoint: undefined,
  });
  for (const [refusal, change, confirmed = "pitchou_1234"] of [
    [/APP is not the Scalingo app pitchou/u, set({ APP: "pitchou-staging" })],
    [/APP is not the Scalingo app pitchou/u, remove("APP")],
    [/PITCHOU_APP is not instructeur/u, set({ PITCHOU_APP: "admin" })],
    [/PUBLIC_PITCHOU_ENV is set/u, set({ PUBLIC_PITCHOU_ENV: "staging" })],
    [/PUBLIC_PITCHOU_ENV is set/u, set({ PUBLIC_PITCHOU_ENV: "" })],
    [/STAGING_RESET_DATA is set/u, set({ STAGING_RESET_DATA: "false" })],
    [/STAGING_EMAIL_ALLOWLIST is set/u, set({ STAGING_EMAIL_ALLOWLIST: "demo@example.org" })],
    [/DATABASE_URL is missing/u, remove("DATABASE_URL")],
    [/DATABASE_URL is missing/u, set({ DATABASE_URL: "postgres://user@db.example.test/" })],
    [/--confirm-database does not name/u, set({}), "pitchou_9999"],
    [/--confirm-database does not name/u, set({}), ""],
    [/S3_BUCKET is missing/u, remove("S3_BUCKET")],
    [/S3_BUCKET is the staging bucket/u, set({ S3_BUCKET: target.bucket })],
  ])
    assert.throws(
      () => assertProductionTarget(change(production), confirmed),
      (error) => refusal.test(error.message) && !error.message.includes("secret"),
      String(refusal),
    );
  assert.throws(
    () => storageTarget(set({ S3_BUCKET: target.bucket })(production), "production"),
    /No object storage/u,
  );
  // The staging environment never passes the production guard, and the reverse.
  assert.throws(() => assertProductionTarget(env, target.database), /APP is not/u);
  assert.throws(() => assertStagingTarget(production));
});
