import { readBundle } from "./bundle-import/bundle.mjs";
import { assertProductionTarget, connectProduction } from "./bundle-import/target.mjs";
import { storage } from "./bundle-import/storage.mjs";
import { run } from "./bundle-import/run.mjs";
import { readAttachmentManifest } from "./local-import/attachments.mjs";
import { parseArguments } from "./bundle-import/args.mjs";

// The only entry point that imports into production. See PRODUCTION.md before running it.
const { apply, path, sha256, limit, confirmDatabase } = parseArguments(
  process.argv.slice(2),
  "production",
);
// Refuse a wrong container before reading the bundle.
assertProductionTarget(process.env, confirmDatabase);
const bundle = await readBundle(path, sha256, "production");
const attachments = await readAttachmentManifest(process.env.ONAGRE_ATTACHMENT_MANIFEST);
const client = await connectProduction(process.env, confirmDatabase);
const objects = storage(process.env, "production");
try {
  await run({
    client,
    objects,
    bundle,
    sha256,
    apply,
    attachments,
    limit,
    environment: "production",
  });
} finally {
  await client.end();
  objects.close();
}
