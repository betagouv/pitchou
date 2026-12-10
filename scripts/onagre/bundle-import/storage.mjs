import { createRequire } from "node:module";
import { storageTarget } from "./target.mjs";
import { reportKey, reportPrefix } from "./report.mjs";
const { S3Client, PutObjectCommand, ListObjectsV2Command, GetObjectCommand } = createRequire(
  new URL("../../../libs/server/package.json", import.meta.url),
)("@aws-sdk/client-s3");

export function storage(env, environment) {
  const { bucket, endpoint } = storageTarget(env, environment);
  const client = new S3Client({
    endpoint,
    forcePathStyle: true,
    maxAttempts: 3,
  });
  const timeout = () => ({ abortSignal: AbortSignal.timeout(30000) });
  async function put(Key, Body, ContentType) {
    await client.send(new PutObjectCommand({ Bucket: bucket, Key, Body, ContentType }), timeout());
  }
  return {
    async upload(files) {
      for (const file of files)
        await put(`files/${file.result.targetId}`, file.body, file.mediaType);
    },
    async report(value) {
      await put(reportKey(value), JSON.stringify(value), "application/json");
    },
    /** The run reports under `prefix`, which stays within the report prefix. */
    async *listReports(prefix = reportPrefix) {
      if (!prefix.startsWith(reportPrefix)) throw new Error(`Reports live under ${reportPrefix}`);
      let ContinuationToken;
      do {
        const page = await client.send(
          new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken }),
          timeout(),
        );
        yield* page.Contents ?? [];
        ContinuationToken = page.NextContinuationToken;
      } while (ContinuationToken);
    },
    /** The content stream of one report. */
    async readReport(Key) {
      if (!Key.startsWith(reportPrefix)) throw new Error(`Reports live under ${reportPrefix}`);
      return (await client.send(new GetObjectCommand({ Bucket: bucket, Key }))).Body;
    },
    close() {
      client.destroy();
    },
  };
}
