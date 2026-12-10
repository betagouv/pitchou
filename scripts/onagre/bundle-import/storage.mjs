import { createRequire } from "node:module";
import { storageTarget } from "./target.mjs";
import { reportKey } from "./report.mjs";
const { S3Client, PutObjectCommand } = createRequire(
  new URL("../../../libs/server/package.json", import.meta.url),
)("@aws-sdk/client-s3");

export function storage(env, environment) {
  const { bucket, endpoint } = storageTarget(env, environment);
  const client = new S3Client({
    endpoint,
    forcePathStyle: true,
    maxAttempts: 3,
  });
  async function put(Key, Body, ContentType) {
    await client.send(new PutObjectCommand({ Bucket: bucket, Key, Body, ContentType }), {
      abortSignal: AbortSignal.timeout(30000),
    });
  }
  return {
    async upload(files) {
      for (const file of files)
        await put(`files/${file.result.targetId}`, file.body, file.mediaType);
    },
    async report(value) {
      await put(reportKey(value), JSON.stringify(value), "application/json");
    },
    close() {
      client.destroy();
    },
  };
}
