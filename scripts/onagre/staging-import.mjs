import { readBundle } from "./bundle-import/bundle.mjs";
import { connectStaging } from "./bundle-import/target.mjs";
import { storage } from "./bundle-import/storage.mjs";
import { run } from "./bundle-import/run.mjs";
import { readAttachmentManifest } from "./local-import/attachments.mjs";
import { parseArguments } from "./bundle-import/args.mjs";

const { apply, path, sha256, reviewerEmail, limit } = parseArguments(
  process.argv.slice(2),
  "staging",
);
const bundle = await readBundle(path, sha256, "staging");
const attachments = await readAttachmentManifest(process.env.ONAGRE_ATTACHMENT_MANIFEST);
const client = await connectStaging(process.env);
const objects = storage(process.env, "staging");
try {
  await run({
    client,
    objects,
    bundle,
    sha256,
    reviewerEmail,
    apply,
    attachments,
    limit,
    environment: "staging",
  });
} finally {
  await client.end();
  objects.close();
}
