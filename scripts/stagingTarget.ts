export const stagingTarget = {
  app: "pitchou-staging",
  admin: "pitchou-admin-staging",
  host: "pitchou-sta-8605.postgresql.a.osc-secnum-fr1.scalingo-dbs.com",
  port: "31000",
  database: "pitchou_sta_8605",
  bucket: "pitchou-staging",
  endpoint: "https://oos.cloudgouv-eu-west-1.outscale.com",
} as const;

export function assertStagingDatabase(env: NodeJS.ProcessEnv) {
  const url = new URL(env.DATABASE_URL ?? "");
  if (
    env.PUBLIC_PITCHOU_ENV !== "staging" ||
    url.hostname !== stagingTarget.host ||
    url.port !== stagingTarget.port ||
    url.pathname !== `/${stagingTarget.database}` ||
    url.username !== stagingTarget.database
  )
    throw new Error("Expected the pinned regular staging database.");
  return url;
}

export function assertStagingTarget(env: NodeJS.ProcessEnv) {
  const url = assertStagingDatabase(env);
  if (
    env.PITCHOU_APP !== "instructeur" ||
    !env.STAGING_EMAIL_ALLOWLIST?.trim() ||
    env.S3_BUCKET !== stagingTarget.bucket ||
    new URL(env.AWS_ENDPOINT_URL_S3 ?? "").origin !== stagingTarget.endpoint
  )
    throw new Error("Expected the pinned regular staging database, storage and email protection");
  return url;
}
