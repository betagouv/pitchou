import { bundleTargets } from "./bundle-import/bundle.mjs";
import { writeBundle } from "./bundle-import/writer.mjs";
import { assertIgnoredFile } from "./local-import/files.mjs";

const [environment, projectsDirectory, output, reviewedThrough, parts = "1", ...extra] =
  process.argv.slice(2);
if (
  !Object.hasOwn(bundleTargets, environment ?? "") ||
  !projectsDirectory ||
  !output ||
  !reviewedThrough ||
  !/^[1-9]\d*$/u.test(parts) ||
  extra.length > 0
)
  throw new Error(
    "Usage: node --import tsx scripts/onagre/write-bundle.mjs staging|production projects/ bundle.json.gz reviewed-cutoff [parts]",
  );
// Source data and bundles stay in ignored private storage, never in Git.
assertIgnoredFile(projectsDirectory);
assertIgnoredFile(output);
for (const part of await writeBundle({
  environment,
  projectsDirectory,
  output,
  reviewedThrough,
  parts: Number(parts),
}))
  console.log(JSON.stringify({ environment, ...part }));
