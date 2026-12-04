import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { relative, resolve, isAbsolute } from "node:path";
export function assertIgnoredFile(path) {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const name = relative(root, resolve(path));
  if (name.startsWith("..") || isAbsolute(name))
    throw new Error("Keep sample data and reports inside the ignored checkout workspace.");
  if (execFileSync("git", ["ls-files", "--", name], { cwd: root, encoding: "utf8" }).trim())
    throw new Error("Migration data must not be tracked by Git.");
  try {
    execFileSync("git", ["check-ignore", "--quiet", "--", name], { cwd: root });
  } catch {
    throw new Error("Migration data and reports must be ignored by Git.");
  }
}

/** Uploads queued Onagre attachment bytes, exclusively to local development storage. */
export async function uploadLocalFiles(files, env) {
  if (files.length === 0) return;
  const endpoint = new URL(env.AWS_ENDPOINT_URL_S3 ?? "");
  if (
    !["localhost", "127.0.0.1"].includes(endpoint.hostname) ||
    endpoint.port !== "9000" ||
    endpoint.protocol !== "http:" ||
    env.S3_BUCKET !== "pitchou-dev"
  )
    throw new Error("Onagre files may only be uploaded to local development storage");
  const { S3Client, PutObjectCommand } = createRequire(
    new URL("../../../libs/server/package.json", import.meta.url),
  )("@aws-sdk/client-s3");
  const s3 = new S3Client({ endpoint: endpoint.href, forcePathStyle: true, maxAttempts: 2 });
  try {
    for (const file of files)
      await s3.send(
        new PutObjectCommand({
          Bucket: env.S3_BUCKET,
          Key: `files/${file.result.targetId}`,
          Body: file.body,
          ContentType: file.mediaType,
        }),
        { abortSignal: AbortSignal.timeout(15000) },
      );
  } finally {
    s3.destroy();
  }
}
